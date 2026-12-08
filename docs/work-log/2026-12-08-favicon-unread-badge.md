## 2026-12-08 — Add a red number on the favicon to show unread messages in Comm (#306)

The little WaveCenter picture on the browser tab now carries a red circle with
the number of Comm messages waiting (1 to 9, then "9+"). A member working in
another tab can see that mail arrived. Opening the chat takes its messages off
the number, and with nothing unread the plain icon comes back.

It counts messages, while the Comm link in the header counts chats, so the two
numbers can differ. If the count cannot be read the tab shows the plain icon
rather than a guess. Nothing in the database changed.
