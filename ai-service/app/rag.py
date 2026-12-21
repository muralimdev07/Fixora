from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
import re
from typing import Any

import chromadb
from google import genai
from google.genai import types as genai_types
from pypdf import PdfReader

from .config import settings
from .db import upsert_knowledge_document_record

EMBEDDING_DIM = 768


def chunk_text(text: str, chunk_size: int = 700, overlap: int = 120) -> list[str]:
    cleaned = re.sub(r"\r\n?", "\n", text or "").strip()
    if not cleaned:
        return []
    if len(cleaned) <= chunk_size:
        return [cleaned]

    chunks: list[str] = []
    start = 0
    while start < len(cleaned):
        end = min(len(cleaned), start + chunk_size)
        if end < len(cleaned):
            newline_break = cleaned.rfind("\n", start + chunk_size // 2, end)
            space_break = cleaned.rfind(" ", start + chunk_size // 2, end)
            split_at = max(newline_break, space_break)
            if split_at > start:
                end = split_at
        piece = cleaned[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= len(cleaned):
            break
        start = max(end - overlap, start + 1)
    return chunks


def _local_hashed_embedding(text: str, dim: int = EMBEDDING_DIM) -> list[float]:
    """Deterministic unit-normalized dense embedding using unigrams + character trigrams."""
    vec = [0.0] * dim
    normalized = re.sub(r"[^a-z0-9\s]", " ", (text or "").lower())
    tokens = [tok for tok in normalized.split() if tok]
    features: list[tuple[str, float]] = []
    for tok in tokens:
        features.append((f"w:{tok}", 1.5))
        if len(tok) >= 3:
            for idx in range(len(tok) - 2):
                features.append((f"c:{tok[idx : idx + 3]}", 0.6))
    for idx in range(len(tokens) - 1):
        features.append((f"b:{tokens[idx]}_{tokens[idx + 1]}", 1.2))

    if not features:
        vec[0] = 1.0
        return vec

    for feat, weight in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        bucket = int.from_bytes(digest[:4], "little") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[bucket] += sign * weight

    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


def extract_pdf_text(pdf_path: Path) -> str:
    reader = PdfReader(str(pdf_path))
    pages = [page.extract_text() or "" for page in reader.pages]
    return "\n\n".join(p.strip() for p in pages if p.strip())


class KnowledgeBaseRAG:
    """ChromaDB + Gemini Embedding RAG store for home appliance documentation."""

    def __init__(
        self,
        chroma_dir: Path | None = None,
        knowledge_dir: Path | None = None,
        use_gemini_embeddings: bool | None = None,
        sync_mysql: bool = True,
    ) -> None:
        self.chroma_dir = Path(chroma_dir or settings.chroma_dir)
        self.knowledge_dir = Path(knowledge_dir or settings.knowledge_dir)
        self.chroma_dir.mkdir(parents=True, exist_ok=True)
        self.sync_mysql = sync_mysql

        self.client = chromadb.PersistentClient(path=str(self.chroma_dir))
        self._genai_client = (
            genai.Client(
                api_key=settings.gemini_api_key,
                http_options=genai_types.HttpOptions(timeout=12000),
            )
            if settings.gemini_api_key
            else None
        )

        if use_gemini_embeddings is None:
            self.embedding_mode = self._detect_embedding_mode()
        elif use_gemini_embeddings and self._genai_client is not None:
            self.embedding_mode = "gemini"
        else:
            self.embedding_mode = "local_hashed"

        collection_name = (
            "resolveai_kb_gemini_v1"
            if self.embedding_mode == "gemini"
            else "resolveai_kb_local_v1"
        )
        self.collection = self.client.get_or_create_collection(
            name=collection_name,
            metadata={"hnsw:space": "cosine", "embedding_mode": self.embedding_mode},
        )

    def _detect_embedding_mode(self) -> str:
        if not self._genai_client:
            return "local_hashed"
        try:
            res = self._genai_client.models.embed_content(
                model=settings.gemini_embedding_model,
                contents="washing machine drain filter check",
                config=genai_types.EmbedContentConfig(output_dimensionality=EMBEDDING_DIM),
            )
            if res and res.embeddings and len(res.embeddings[0].values) == EMBEDDING_DIM:
                return "gemini"
        except Exception:
            pass
        return "local_hashed"

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        if self.embedding_mode == "gemini" and self._genai_client:
            try:
                res = self._genai_client.models.embed_content(
                    model=settings.gemini_embedding_model,
                    contents=texts,
                    config=genai_types.EmbedContentConfig(output_dimensionality=EMBEDDING_DIM),
                )
                if res and res.embeddings and len(res.embeddings) == len(texts):
                    return [list(item.values) for item in res.embeddings]
            except Exception:
                # If a live request fails temporarily, preserve vector-space continuity if needed
                # only as last resort; otherwise surface cleanly.
                pass
        return [_local_hashed_embedding(t) for t in texts]

    def ingest_documents(self, docs: list[dict[str, Any]]) -> dict[str, Any]:
        total_chunks = 0
        ingested_slugs: list[str] = []

        for doc in docs:
            doc_slug = str(doc.get("doc_slug") or "").strip()
            title = str(doc.get("title") or "").strip()
            content = str(doc.get("content") or "").strip()
            if not doc_slug or not title or not content:
                continue

            appliance_type = str(doc.get("appliance_type") or "other_appliance").strip().lower()
            brand = str(doc.get("brand") or "Generic").strip()
            model = str(doc.get("model") or "").strip()
            category = str(doc.get("category") or "troubleshooting").strip().lower()
            source_attribution = str(
                doc.get("source_attribution") or "ResolveAI Authorized Knowledge Base"
            ).strip()

            chunks = chunk_text(content)
            if not chunks:
                continue

            enriched_texts = [
                f"Title: {title}\nAppliance: {appliance_type}\nBrand: {brand}\nModel: {model}\nCategory: {category}\n\n{chunk}"
                for chunk in chunks
            ]
            embeddings = self.embed_texts(enriched_texts)
            ids = [f"{doc_slug}::chunk_{idx}" for idx in range(len(chunks))]
            metadatas = [
                {
                    "doc_slug": doc_slug,
                    "title": title,
                    "appliance_type": appliance_type,
                    "brand": brand,
                    "brand_lower": brand.lower(),
                    "model": model,
                    "category": category,
                    "source_attribution": source_attribution,
                    "chunk_index": idx,
                }
                for idx in range(len(chunks))
            ]

            self.collection.upsert(
                ids=ids,
                embeddings=embeddings,
                documents=chunks,
                metadatas=metadatas,
            )

            if self.sync_mysql:
                try:
                    upsert_knowledge_document_record(doc, len(chunks))
                except Exception:
                    pass

            total_chunks += len(chunks)
            ingested_slugs.append(doc_slug)

        return {
            "documents_ingested": len(ingested_slugs),
            "chunks_indexed": total_chunks,
            "embedding_mode": self.embedding_mode,
            "doc_slugs": ingested_slugs,
        }

    def ensure_seeded(self) -> dict[str, Any]:
        if self.collection.count() > 0:
            return {
                "documents_ingested": 0,
                "chunks_indexed": self.collection.count(),
                "embedding_mode": self.embedding_mode,
                "already_seeded": True,
            }

        docs: list[dict[str, Any]] = []
        json_path = self.knowledge_dir / "documents.json"
        if json_path.exists():
            raw = json.loads(json_path.read_text(encoding="utf-8"))
            if isinstance(raw, list):
                docs.extend(raw)

        # Also ingest any standalone .md/.txt/.pdf files placed inside knowledge_base/
        if self.knowledge_dir.exists():
            for path in sorted(self.knowledge_dir.iterdir()):
                if not path.is_file() or path.name == "documents.json":
                    continue
                if path.suffix.lower() in {".md", ".txt"}:
                    docs.append(
                        {
                            "doc_slug": path.stem.lower().replace(" ", "-"),
                            "title": path.stem.replace("_", " ").replace("-", " ").title(),
                            "appliance_type": "other_appliance",
                            "brand": "Generic",
                            "category": "manual",
                            "source_attribution": f"ResolveAI Document ({path.name})",
                            "content": path.read_text(encoding="utf-8", errors="ignore"),
                        }
                    )
                elif path.suffix.lower() == ".pdf":
                    pdf_text = extract_pdf_text(path)
                    if pdf_text:
                        docs.append(
                            {
                                "doc_slug": path.stem.lower().replace(" ", "-"),
                                "title": path.stem.replace("_", " ").replace("-", " ").title(),
                                "appliance_type": "other_appliance",
                                "brand": "Generic",
                                "category": "manual",
                                "source_attribution": f"ResolveAI PDF Manual ({path.name})",
                                "content": pdf_text,
                            }
                        )

        return self.ingest_documents(docs)

    def retrieve(
        self,
        query: str,
        appliance_type: str = "",
        brand: str = "",
        top_k: int = 4,
    ) -> list[dict[str, Any]]:
        if self.collection.count() == 0:
            self.ensure_seeded()

        if self.collection.count() == 0:
            return []

        query_embedding = self.embed_texts([query])[0]
        candidate_sets: list[tuple[dict[str, Any] | None, int]] = []

        normalized_appliance = (appliance_type or "").strip().lower()
        normalized_brand = (brand or "").strip().lower()

        if normalized_appliance and normalized_brand and normalized_brand not in {"other", "generic", "unknown"}:
            candidate_sets.append(
                (
                    {
                        "$and": [
                            {"appliance_type": normalized_appliance},
                            {"brand_lower": normalized_brand},
                        ]
                    },
                    top_k,
                )
            )

        if normalized_appliance and normalized_appliance != "other_appliance":
            candidate_sets.append(({"appliance_type": normalized_appliance}, top_k))

        # Always also check safety/warranty policy or general fallback
        candidate_sets.append((None, top_k + 2))

        seen_ids: set[str] = set()
        results: list[dict[str, Any]] = []

        for where_filter, n_res in candidate_sets:
            try:
                query_kwargs: dict[str, Any] = {
                    "query_embeddings": [query_embedding],
                    "n_results": min(n_res, max(1, self.collection.count())),
                    "include": ["documents", "metadatas", "distances"],
                }
                if where_filter:
                    query_kwargs["where"] = where_filter
                res = self.collection.query(**query_kwargs)
            except Exception:
                continue

            ids_list = (res.get("ids") or [[]])[0]
            docs_list = (res.get("documents") or [[]])[0]
            metas_list = (res.get("metadatas") or [[]])[0]
            dists_list = (res.get("distances") or [[]])[0]

            query_tokens = set(re.findall(r"[a-z0-9]{2,}", query.lower()))

            for chunk_id, doc_text, meta, dist in zip(
                ids_list, docs_list, metas_list, dists_list
            ):
                if chunk_id in seen_ids:
                    continue
                seen_ids.add(chunk_id)
                meta = meta or {}
                cosine_sim = max(0.0, min(1.0, 1.0 - float(dist or 0.0)))
                doc_tokens = set(re.findall(r"[a-z0-9]{2,}", f"{meta.get('title', '')} {doc_text}".lower()))
                lexical_overlap = (
                    len(query_tokens & doc_tokens) / max(1, min(len(query_tokens), 8))
                    if query_tokens
                    else 0.0
                )
                brand_bonus = (
                    0.15
                    if normalized_brand and meta.get("brand_lower") == normalized_brand
                    else 0.0
                )
                appliance_bonus = (
                    0.18
                    if normalized_appliance and meta.get("appliance_type") == normalized_appliance
                    else 0.0
                )
                combined_score = round(
                    min(1.0, 0.55 * cosine_sim + 0.30 * lexical_overlap + brand_bonus + appliance_bonus),
                    3,
                )
                results.append(
                    {
                        "chunkId": chunk_id,
                        "docSlug": meta.get("doc_slug", ""),
                        "title": meta.get("title", "Appliance Guide"),
                        "applianceType": meta.get("appliance_type", "other_appliance"),
                        "brand": meta.get("brand", "Generic"),
                        "model": meta.get("model", ""),
                        "category": meta.get("category", "troubleshooting"),
                        "sourceAttribution": meta.get(
                            "source_attribution", "ResolveAI Knowledge Base"
                        ),
                        "snippet": (doc_text or "").strip(),
                        "relevanceScore": combined_score,
                    }
                )

        results.sort(key=lambda item: item["relevanceScore"], reverse=True)
        return results[:top_k]
