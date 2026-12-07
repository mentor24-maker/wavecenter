## 2026-12-07 — Add a quiz module (#300)

The website builder now has a Quiz, like the Poll but with right answers. A
manager writes True or False and Multiple choice questions and marks the right
ones. A signed-in member takes the quiz once, then sees their score and which
answers they got wrong.

The part that needed care: anyone can read a published page, so the right
answers are not saved in it. They are kept in a separate list only website
managers can open, and the database does the marking itself, so nobody can
peek or give themselves a score.

Still to come (WC-338): choose-all-that-apply and typed answers.
