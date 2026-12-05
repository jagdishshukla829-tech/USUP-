# USUP AI — Backend & Deployment Guide

Developed and Owned by Utkarsh Shukla, Pandey.

## Architecture Overview
- **Server (`server.ts`)**: Express.js API + Vite SSR/SPA middleware on port `3000`.
- **AI Gateway (`server/gemini.ts`)**: Server-side `@google/genai` SDK calls for streaming multi-turn chat (`gemini-4-hydrogen`), live Google Search grounding, Image Studio text-to-image & image-to-image (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-2.1`), audio transcription (`gemini-3.5-transcribe`), and text-to-speech (`gemini-3.8-flash-lite-tts`).
- **Authentication (`server/auth.ts`)**: `scrypt` password hashing, HMAC-SHA256 signed session tokens (cookie + Bearer), Google Sign-In ID token verification (`google-auth-library`), and role-based User/Admin authorization.
- **Persistence (`server/db.ts` + `supabase/schema.sql`)**: Atomic file-backed persistence (`./data/usup-ai.json`) out of the box with optional Supabase REST synchronization (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`).

## Standalone Deployment Steps
1. Configure environment variables from `.env.example` (`GEMINI_API_KEY`, `PORT`, and optionally `GOOGLE_CLIENT_ID`, `VITE_GOOGLE_CLIENT_ID`, `ADMIN_EMAIL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`).
2. If using Supabase PostgreSQL, run `supabase/schema.sql` in the Supabase SQL Editor.
3. Install dependencies and build:
   ```bash
   npm install
   npm run build
   npm start
   ```
