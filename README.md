# Myrror

Myrror is a fashion app where you try clothes on a 3D avatar of yourself before you buy them, and ask a stylist whether your outfit works.

You upload a photo, add your height, weight and skin tone, and Myrror builds an avatar with your face. You pick clothes from your wardrobe, put them on the avatar, and get feedback on the look.

## Why I am building this

When you shop online you only see clothes on a model. You do not know how they will look on your body or with your skin tone, which is a big reason people return what they buy. Most people also have no one to ask "is this fine?" before they step out. Myrror tries to fix both: see it on yourself first, and get a quick second opinion.

## What works right now

**Backend (FastAPI + PostgreSQL)**
- Signup and login with bcrypt password hashing and JWT tokens
- Wardrobe CRUD: add, list, view, update and delete clothing items (name, category, colour)
- Every wardrobe item belongs to the logged in user, so users only see their own clothes

**Frontend (React + TypeScript + Vite)**
- Landing page with cycling demo looks
- Avatar setup: photo, height, weight, skin tone and a Women / Men "universe" toggle, with the avatar updating live
- 3D avatar built with three.js. Body proportions follow your height and weight, it can idle or walk, and you can drag to rotate it
- Face from photo: MediaPipe Face Landmarker finds 468 points on your face and maps your photo onto a 3D face mesh. This runs fully in the browser, so the photo is never uploaded
- Studio: a clothing rack from your wardrobe, click a piece to try it on, with rules for what replaces what (a dress replaces top and bottom)
- Outfit check chat ("Ask Myrror"): scores the look using colour theory rules. It runs in the browser for now and will move to an LLM endpoint later
- Falls back to a flat SVG avatar if the browser has no WebGL

## Tech stack

| Part | Tools |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, React Router |
| 3D and face | three.js, MediaPipe Tasks Vision |
| Backend | FastAPI, SQLAlchemy, Pydantic |
| Database | PostgreSQL (psycopg2) |
| Auth | JWT (python-jose), bcrypt |

## Project structure

```
Myrror/
├── app/                    FastAPI backend
│   ├── main.py             app, CORS, routers, /health
│   ├── api/                auth.py, wardrobe.py (routes)
│   ├── core/               security.py (hashing, JWT), dependencies.py (current user)
│   ├── database/           connection.py, init_db.py (creates tables)
│   ├── models/             SQLAlchemy models: User, WardrobeItem
│   └── schemas/            Pydantic request and response models
├── frontend/               React app
│   └── src/
│       ├── pages/          Landing, AvatarSetup, Studio, Login, Register, Wardrobe
│       ├── components/     Avatar3D, AvatarFigure, Rack, StylistChat, LookCard, ...
│       ├── lib/            avatar3d.ts, faceCapture.ts, garments.ts, stylist.ts
│       ├── context/        AuthContext, ProfileContext
│       └── api/            calls to the backend
└── requirements.txt
```

`frontend/FRONTEND_GUIDE.md` explains how the frontend pieces connect.

## Running it locally

### Requirements
- Python 3.10 or newer
- Node.js 20 or newer
- PostgreSQL

### Backend

```bash
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

Create a `.env` file in the project root:

```
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/myrror
SECRET_KEY=any_long_random_string
```

Create the tables and start the server. The frontend expects the API on port 8001:

```bash
python -m app.database.init_db
uvicorn app.main:app --reload --port 8001
```

API docs are at http://127.0.0.1:8001/docs

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173

## API

| Method | Route | Auth | What it does |
|---|---|---|---|
| GET | `/health` | No | Health check |
| POST | `/auth/signup` | No | Create an account |
| POST | `/auth/login` | No | Returns a JWT access token |
| POST | `/wardrobe` | Yes | Add a clothing item |
| GET | `/wardrobe` | Yes | List your items |
| GET | `/wardrobe/{id}` | Yes | Get one item |
| PUT | `/wardrobe/{id}` | Yes | Update an item |
| DELETE | `/wardrobe/{id}` | Yes | Delete an item |

Send the token as `Authorization: Bearer <token>`.

## What I am working on next

- Style Universe: a character select screen where each style (streetwear, techwear, ethnic fusion and more) is a character you can explore, with a "Shop the Look" panel
- Moving the outfit check to a backend endpoint that uses an LLM, including feedback on a photo of what you are wearing
- Real clothing images on the rack (image and size fields in the wardrobe model)
- Saving the avatar profile to the backend instead of localStorage
- Trying on clothes from shopping sites like Myntra and Nykaa

## Author

Amisha Sharma
[GitHub](https://github.com/amishasharma2220) · [LinkedIn](https://linkedin.com/in/amishasharma2220)
