# FIXORA AI — Mobile App + Node.js/Express + MySQL Authentication

**From Fault to Fix.**

> An intelligent AI-powered platform that helps users identify appliance faults through images, understand possible causes, receive safe troubleshooting guidance, and discover nearby repair professionals.

## Architecture Overview

```text
fixora-ai/
├── apps/
│   └── mobile/             # React Native + Expo SDK 52 + TypeScript (Customer Mobile App)
├── backend/                # Node.js + Express + MySQL + bcrypt + JWT REST API
│   ├── sql/                # Safe CREATE TABLE IF NOT EXISTS SQL migrations
│   ├── scripts/            # Live MySQL + REST API verification script
│   ├── tests/              # Automated unit/route tests (mocked DB)
│   └── src/
├── packages/
│   └── shared/             # Shared brand copy, theme tokens, TypeScript types & form validation
└── package.json
```

---

## Database Schema (`fixora_ai_db`)

Table: `users` (created safely via `CREATE TABLE IF NOT EXISTS` in `backend/sql/001_create_users_table.sql` if not already present; existing tables are never dropped or truncated):

- `id` (`BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY`)
- `full_name` (`VARCHAR(120) NOT NULL`)
- `email` (`VARCHAR(255) NOT NULL UNIQUE`)
- `password_hash` (`VARCHAR(255) NOT NULL`)
- `role` (`ENUM('customer', 'shop_owner', 'admin') DEFAULT 'customer'`)
- `created_at` (`TIMESTAMP DEFAULT CURRENT_TIMESTAMP`)
- `updated_at` (`TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`)

---

## REST API Endpoints

- `GET /api/health` — Checks server & MySQL pool connectivity
- `POST /api/auth/register` — Validates input, checks duplicate email (`409`), hashes password with `bcrypt`, inserts into `users`, returns `{ message, token, user }` (`201`)
- `POST /api/auth/login` — Verifies email & `bcrypt` password hash, returns `{ message, token, user }` (`200`) or `401`
- `GET /api/auth/me` — Requires `Authorization: Bearer <token>`, verifies JWT, returns `{ user }` (`200`) or `401`

---

## Configuration & Startup

### 1. Backend (`backend/.env`)
1. Copy `backend/.env.example` to `backend/.env` (if not already present) and fill in your local MySQL credentials for `fixora_ai_db` and a strong `JWT_SECRET`:
   ```env
   PORT=5000
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=your_mysql_password
   DB_NAME=fixora_ai_db
   JWT_SECRET=your_long_random_secret
   JWT_EXPIRES_IN=7d
   ```
2. Start the backend server:
   ```bash
   npm run start:backend
   ```
   (Or `npm run dev:backend` for watch mode.)

### 2. Mobile App (`apps/mobile/.env`)
1. Copy `apps/mobile/.env.example` to `apps/mobile/.env`:
   - **Physical Android / iOS device** (same Wi-Fi network as your PC): run `ipconfig` on Windows and use your computer's LAN IPv4 address:
     ```env
     EXPO_PUBLIC_API_URL=http://192.168.1.XX:5000
     ```
   - **Android Emulator** on the same PC:
     ```env
     EXPO_PUBLIC_API_URL=http://10.0.2.2:5000
     ```
2. Start Expo:
   ```bash
   npm run dev:mobile
   ```

---

## Verification Commands

- Unit / route tests (mocked DB):
  ```bash
  node --test backend/tests/auth.test.mjs
  ```
- Live backend + MySQL end-to-end verification (requires running backend + `fixora_ai_db`):
  ```bash
  node backend/scripts/verify-auth.mjs
  ```
- Mobile TypeScript check:
  ```bash
  npm run typecheck:mobile
  ```
