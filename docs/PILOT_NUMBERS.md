# Pilot numbers

Eight counts that say whether the Foster pilot is working. Each has an
all-time total and the last 7 days.

| # | Number | What it counts |
|---|--------|----------------|
| 1 | Accounts | Every profile created. |
| 2 | Foster homes listed | Published homes that moderators have not hidden and whose owner is not suspended. |
| 3 | Animals posted | Foster cases posted. |
| 4 | Requests sent | Applications and invitations between homes and animals. |
| 5 | Requests accepted | Requests that became a reservation. |
| 6 | Animals received in care | Placements where the home confirmed the animal arrived. |
| 7 | Animals adopted after care | Care that ended with the foster or someone else adopting. |
| 8 | Danger reports answered within 2 hours | "Animal in danger" reports resolved or dismissed by a moderator within 2 hours ("in review" does not count), shown as answered / all. |

## Where to see them

- **In the app:** Profile → PetPal moderation → Pilot numbers (moderators only).
- **In Supabase:** SQL editor → `select * from public.pilot_numbers();`

A signed-in member who is not a moderator gets "Platform moderator required".
The function is defined in `petpal-supabase/supabase/migrations/0047_pilot_numbers.sql`.

## App errors

Crashes and unexpected errors in the app are recorded in `public.client_errors`
(migration 0051): the error message, where it came from, the screen, the app
version and the platform. Form contents, tokens and messages are never sent.
Only signed-in people are recorded, at most 30 reports per person per hour,
and reports are kept for 30 days. Moderators can read them; nobody else can.

```sql
select created_at, kind, message, screen, platform, app_version
from public.client_errors
order by created_at desc
limit 50;
```
