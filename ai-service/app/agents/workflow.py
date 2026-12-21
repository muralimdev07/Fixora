from __future__ import annotations

from typing import Callable

from langgraph.graph import END, START, StateGraph

from .. import db
from ..rag import KnowledgeBaseRAG
from .nodes import (
    agent1_customer_understanding,
    agent2_previous_complaint_recognition,
    agent3_knowledge_retrieval_and_solution,
    agent4_resolution_and_ticket_management,
    agent5_follow_up_and_escalation,
)
from .state import ResolveAIState


def route_after_history(state: ResolveAIState) -> str:
    """
    Conditional edge after Agent 2:
    Critical/emergency safety hazards bypass DIY instructions and route straight to safe containment in Agent 3
    or ticket creation -> escalation; we keep the explicit route visible for auditability.
    """
    if state.get("safety_emergency"):
        return "safety_containment"
    return "knowledge_retrieval"


def route_after_ticket(state: ResolveAIState) -> str:
    """
    Conditional edge after Agent 4:
    Only unresolved tickets proceed to Agent 5 for follow-up/escalation checks.
    """
    if state.get("ticket_status") == "Resolved":
        return "done"
    return "follow_up_escalation"


def build_resolveai_workflow(
    rag_store: KnowledgeBaseRAG | None = None,
    complaints_fetcher: Callable = db.fetch_customer_open_complaints,
):
    graph = StateGraph(ResolveAIState)

    def _agent2(state: ResolveAIState):
        return agent2_previous_complaint_recognition(
            state, complaints_fetcher=complaints_fetcher
        )

    def _agent3(state: ResolveAIState):
        return agent3_knowledge_retrieval_and_solution(state, rag_store=rag_store)

    graph.add_node("agent1_understanding", agent1_customer_understanding)
    graph.add_node("agent2_previous_complaint", _agent2)
    graph.add_node("agent3_knowledge_solution", _agent3)
    graph.add_node("agent4_ticket_management", agent4_resolution_and_ticket_management)
    graph.add_node("agent5_follow_up_escalation", agent5_follow_up_and_escalation)

    graph.add_edge(START, "agent1_understanding")
    graph.add_edge("agent1_understanding", "agent2_previous_complaint")

    graph.add_conditional_edges(
        "agent2_previous_complaint",
        route_after_history,
        {
            "safety_containment": "agent3_knowledge_solution",
            "knowledge_retrieval": "agent3_knowledge_solution",
        },
    )

    graph.add_edge("agent3_knowledge_solution", "agent4_ticket_management")

    graph.add_conditional_edges(
        "agent4_ticket_management",
        route_after_ticket,
        {
            "follow_up_escalation": "agent5_follow_up_escalation",
            "done": END,
        },
    )

    graph.add_edge("agent5_follow_up_escalation", END)
    return graph.compile()
