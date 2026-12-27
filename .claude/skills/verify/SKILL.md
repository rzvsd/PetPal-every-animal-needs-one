---
name: verify
description: "Check a change to PetPal by running the real app and trying to break it. Use before calling any change to what the app does finished, but not for docs or tests alone."
---

Run everything from `frontend/`. Use local or test data only: never real customers, payments, messages or live servers.

1. Build: `npx vite build`
2. Start: `REACT_APP_SUPABASE_URL= REACT_APP_SUPABASE_ANON_KEY= REACT_APP_ALLOW_LOCAL_DEMO=true npm start -- --no-open`. It is ready when it prints `http://127.0.0.1:3000/`. Stop only what you started.
3. Use the change the way a user would, then try to break it: empty, odd and very long text in a profile, a case and a chat; the same tap twice (Like, Send, Accept); Back halfway through a form; reload in the middle of a flow; no connection; a very large photo or none; a narrow phone (360 px wide).
4. Say what you ran and what it showed. If it did not build or start, give the error. Never say it works without
   having run it.

The settings in step 2 keep the app away from the live server and show the local demo button on the sign-in screen (Bash; in PowerShell set
them with `$env:` first). Push messages, the camera and walk recording work only in the Android dev app: say so instead of guessing.
