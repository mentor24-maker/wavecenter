## 2026-11-29 — Make the home page of app.wavecenter.com display page from website manager (#255)

A website manager can now choose which page members see when they open
WaveCenter. In Admin → Website, a published page has a new button, **Make
this the home page**. Once it is pressed, members who are signed in see that
page at the home address instead of the Home dashboard. Visitors who are not
signed in still see the landing page with the log-in form, as Dane chose
("C").

There is only ever one home page. Choosing a new one takes the mark off the
old one, and a draft can never be the home page. If no page is chosen, the
chosen page is empty, or it cannot be read, members get the Home dashboard
as before, so the front door is never blank. Only a role with Manage website
can make the choice. WaveCenter's rules and the database both enforce this.

The page at the home address is drawn by the same code as the page at its
own address, so the two always match.
