# Tasks — PetPal

Status: `todo` | `doing` | `done` | `blocked` | `superseded by T-xx` (closed; T-xx does the work).
A task is ready when its status is `todo` and every task in `depends` is `done`.
`- [x] T-xx title` is a finished task; its full entry is in `harness/archive.md`.
Tasks with no shared `owns` files can run in parallel.
`depends` names the output each earlier task gives this one: `T-02 (the User type in models.ts)`.
`risk: wide (<why>)` for shared utilities, auth, schemas, public APIs and hot spots; else `normal`.
