# Switching on WaveCenter email (Brevo)

A click-by-click guide for Dane. When it is done:

- **Members-page messages arrive by email.** Today they are saved but never
  sent, because WaveCenter has no Brevo key.
- **Sign-in links reach everyone.** Today they go through Supabase's built-in
  sender, which only delivers to members of the Supabase organisation, a few
  an hour.

**Why Brevo.** Resend, the first choice (2026-10-30), would not add
`wavecenter.com` on its free plan, and the paid plan is not affordable now.
On 2026-11-30 Dane chose **Brevo's free plan** instead (WC-315: "Let's roll
with the Brevo option"). It sends about 300 emails a day, lets WaveCenter
send from its own domain, and offers both an HTTPS sending address (for
members' messages) and SMTP (for Supabase's sign-in emails).

**Why this matters now.** Until Step 4 is done, every new member who is not
in the Supabase organisation signs up and is stuck unconfirmed: Supabase
says "confirmation sent", but its built-in sender never delivers the email.
On 2026-11-27, 2 of WaveCenter's 7 accounts were stuck that way.

Members-page messages come from **`WaveCenter <noreply@wavecenter.com>`**
(Dane's choice, 2026-11-01). Account emails (confirm your email, confirm a
new address, reset your password) come from **`WaveCenter Admin
<noreply@wavecenter.com>`** (Dane's "A", WC-257, 2026-11-27). A member's message has no reply-to address: it names its
sender and says to answer on Your profile in WaveCenter, so a reply reaches
nobody's inbox and shows nobody's address (Dane's "A", 2026-11-01).

Five steps, in order. Allow about 30 minutes, most of it waiting for DNS.
Only Dane does steps 1 to 3: they involve a browser login and the secret
keys, and a key is never typed into a terminal or pasted into a chat.

**Words used here.** *DNS* is the internet's address book: records that say
which server handles each name. *Authenticating a domain* proves to Brevo
(and to every inbox) that WaveCenter owns `wavecenter.com`, so mail from it
is trusted rather than treated as spam. *SMTP* is the standard way one mail
system hands an email to another. Supabase uses it to hand sign-in emails to
Brevo. Brevo gives two different keys: an **API key** (starts `xkeysib-`)
that WaveCenter's server uses to send members' messages, and an **SMTP key**
(starts `xsmtpsib-`) that Supabase uses as its password.

Brevo changes its menus from time to time. If a button below has a slightly
different name, use the one that means the same thing; if a whole page is
missing, stop and ask an agent session to update this guide.

---

## Step 1. Authenticate `wavecenter.com` in Brevo

The domain's DNS is at **GoDaddy** since 2026-11-06 (name servers
`ns43.domaincontrol.com` and `ns44.domaincontrol.com`; `domaincontrol.com`
is GoDaddy's). Until then it was at Hostinger, whose name servers were
`ns1.dns-parking.com` and `ns2.dns-parking.com`.

**Before you start** (an agent session can run this, or Dane can paste it
into a terminal in the WaveCenter folder):

```
dig +short NS wavecenter.com
```

It should print these two lines, in either order:

```
ns43.domaincontrol.com.
ns44.domaincontrol.com.
```

If it prints anything else, the DNS has moved again: stop and ask an agent
session to update this guide before adding any record.

**1a. In Brevo.**

1. Sign up at [brevo.com](https://www.brevo.com) on the **Free** plan (or sign
   in), and finish any account questions it asks.
2. Open [app.brevo.com/senders/domain/list](https://app.brevo.com/senders/domain/list)
   (account menu, top right → **Senders, Domains & Dedicated IPs** →
   **Domains**).
3. Click **Add a domain**. Type `wavecenter.com`. Click **Add a domain** (or
   **Save**).
4. When Brevo offers to authenticate it **automatically** by signing in to
   GoDaddy, choose the option to **authenticate the domain yourself**
   instead. The automatic route edits GoDaddy's records without showing you
   which, and the SPF rule below matters.
5. You should see a list of **DNS records**, usually:
   - a `TXT` record on `@` whose value starts `brevo-code:` (proves you own
     the domain),
   - one or two **DKIM** records (a signature that proves an email really
     came from WaveCenter), named like `brevo1._domainkey` and
     `brevo2._domainkey` (`CNAME`), or `mail._domainkey` (`TXT`),
   - a `TXT` record named `_dmarc`,
   - sometimes an **SPF** value containing `include:spf.brevo.com`.

   Leave this tab open.

**Already at GoDaddy: do not touch these.**

| Type | Name | What it does |
|---|---|---|
| `CNAME` | `app` | sends `app.wavecenter.com` to this app on Vercel |
| `A` | `@` | sends `wavecenter.com` (the public website) to Vercel |
| `CNAME` | `www` | sends `www.wavecenter.com` to Vercel |

Changing or deleting any of them takes the app or the public website off the
internet. (`@` is GoDaddy's name for the bare domain, `wavecenter.com`
itself.)

There are also two `MX` records on `@` (`mx1.hostinger.com`,
`mx2.hostinger.com`) and an SPF `TXT` record on `@`
(`v=spf1 include:_spf.mail.hostinger.com ~all`), copied over from Hostinger.
They point at the Hostinger mailbox, which went down with its plan on
2026-11-05, so no mail reaches `@wavecenter.com` addresses today. Brevo does
not need the `MX` records and they do not get in its way: leave them for
this guide. Whether to delete them is a separate decision.

**The SPF rule: never a second `v=spf1` record on `@`.** A domain may have
only one SPF record (a `TXT` value starting `v=spf1`); with two, inboxes
treat both as broken and mail lands in spam. So if Brevo asks for SPF, do
**not** add a new record. **Edit** the existing one on `@` and put Brevo's
part inside it, before `~all`:

```
v=spf1 include:_spf.mail.hostinger.com include:spf.brevo.com ~all
```

The `brevo-code:` record is also a `TXT` on `@`, but it is not SPF (it does
not start `v=spf1`), so adding it as a new record is right.

**1b. In GoDaddy, add each record Brevo shows.**

1. Open [dcc.godaddy.com/control/portfolio](https://dcc.godaddy.com/control/portfolio)
   and sign in. This is GoDaddy's **Domain Portfolio**.
2. Click `wavecenter.com`. That opens its **Domain Settings** page.
3. Click **DNS**. You should see the record list, including the `app`
   CNAME and the `www` CNAME from the table above.
4. For each record on the Brevo page (except SPF, done by editing as above):
   - Click **Add New Record**.
   - **Type**: choose the type Brevo shows (`TXT` or `CNAME`).
   - **Name**: GoDaddy wants the name "without the domain name". Type only
     the part Brevo shows **before** `.wavecenter.com`, such as
     `brevo1._domainkey` or `_dmarc`, or `@` for the `brevo-code` record.
     GoDaddy adds `.wavecenter.com` itself, so typing
     `brevo1._domainkey.wavecenter.com` here would create
     `brevo1._domainkey.wavecenter.com.wavecenter.com`, and Brevo would never
     find it.
   - **Value**: use the copy button on the Brevo page and paste. A DKIM
     value must be pasted whole.
   - **TTL** (how long other computers may remember the record): leave
     GoDaddy's default, 1 hour.
   - Click **Save**. (If you used **Add More Records** to fill in several at
     once, the button is **Save All Records**.) The record should appear in
     the list.
5. The `_dmarc` record: add it only if GoDaddy's list has no `_dmarc` record
   already. If one exists, leave it alone.

**1c. Back in Brevo.**

1. Click **Authenticate this email domain** (or **Verify**).
2. Each record turns green, usually within 5–30 minutes, sometimes a few
   hours. The domain then shows **Authenticated**.

If a record stays red after an hour, the usual cause is the Name field: open
that record in GoDaddy's DNS list and check it holds only the short name,
with no `.wavecenter.com` on the end. An agent session can check what the
world sees with `dig +short TXT wavecenter.com` and
`dig +short CNAME brevo1._domainkey.wavecenter.com`.

**1d. Add the sender.** Open
[app.brevo.com/senders/list](https://app.brevo.com/senders/list)
(**Senders, Domains & Dedicated IPs** → **Senders**), click **Add sender**,
name `WaveCenter`, email `noreply@wavecenter.com`, and save. Because the
domain is authenticated, Brevo accepts it without a confirmation email (none
could arrive: `noreply@wavecenter.com` has no mailbox). WaveCenter sets the
display name on each email itself, so this one sender covers both
`WaveCenter` and `WaveCenter Admin`.

---

## Step 2. Create the Brevo API key and the SMTP key

Both are on [app.brevo.com/settings/keys/api](https://app.brevo.com/settings/keys/api)
(account menu → **SMTP & API**).

**2a. The API key** (for members' messages).

1. On the **API Keys** tab, click **Generate a new API key**.
2. Name: `WaveCenter`. Click **Generate**.
3. Brevo shows the key **once**, starting `xkeysib-`. Click the copy
   button. Keep the tab open until step 3 is done. If you lose it, delete
   the key and make a new one.

Brevo's API keys cannot be limited to sending only: this key can change the
whole Brevo account. That is why it lives only in Doppler and Vercel, on the
server, and never in a browser, a chat or a terminal.

**2b. The SMTP key** (for Supabase's sign-in emails, step 4).

1. On the **SMTP** tab, note the **SMTP server** (`smtp-relay.brevo.com`),
   the **Port** (`587`) and the **Login**. Use the Login exactly as Brevo
   shows it: on older accounts it is the account's own email, on newer ones
   an address ending `@smtp-brevo.com`. Both are normal.
2. Click **Generate a new SMTP key**, name it `Supabase`, and copy the key
   (starts `xsmtpsib-`). It too is shown once; it goes straight into step 4.

**2c. Let Vercel's servers use the key.** Brevo can block API calls from
internet addresses it has not seen before (**Security** → **Authorised
IPs**). Vercel's servers change address all the time, so if that blocking
is on, members' messages would be refused. Open
[app.brevo.com/security/authorised_ips](https://app.brevo.com/security/authorised_ips)
and, if blocking is on, turn it **off** (Brevo calls it deactivating the
blocking of unknown IP addresses).

---

## Step 3. Put the API key into Doppler and Vercel, then redeploy

**3a. Doppler** holds WaveCenter's keys for scripts and the Mac Mini.

1. Open [dashboard.doppler.com](https://dashboard.doppler.com), then project
   **wavecenter**, then config **dev**.
2. Click **Add Secret**. Name: `BREVO_API_KEY`. Value: paste the API key
   (`xkeysib-…`), not the SMTP key.
3. Click the purple **Save** in the upper right.
4. Go back to **wavecenter**, open config **prd**, and do the same.

**3b. Vercel** holds the copy the live app uses.

1. Open [vercel.com/dane-of-earth/app-wavecenter/settings/environment-variables](https://vercel.com/dane-of-earth/app-wavecenter/settings/environment-variables).
2. Key: `BREVO_API_KEY`. Value: paste the key. Environments: tick
   **Production** and **Preview** (not Development). Mark it **Sensitive** if
   the option is there.
3. Click **Save**.
4. Check the list also has `SUPABASE_SERVICE_ROLE_KEY` for **Production** and
   **Preview**. The server uses it to look up the recipient's address (no
   member's session can), so without it a message is saved but not emailed,
   and the form says WaveCenter cannot look up addresses yet. If it is
   missing, an agent session copies it from Doppler `prd`; it stays on the
   server and never reaches the browser.

**3c. Redeploy.** Vercel reads keys only when it builds (engineering rule 4),
so the saved key does nothing until a fresh build.

1. Open [vercel.com/dane-of-earth/app-wavecenter/deployments](https://vercel.com/dane-of-earth/app-wavecenter/deployments).
2. On the top deployment marked **Production**, click the **⋯** menu, then
   **Redeploy**, then **Redeploy** again.
3. Wait for **Ready** (about two minutes).

**Check it** (an agent session can run this, or Dane can paste it into a
terminal in the WaveCenter folder):

```
npm run doctor
npm run email:test -- --to daneofearth@gmail.com
```

`doctor` should show `BREVO_API_KEY  present  present`. `email:test` should
print `sent: Brevo accepted the test email … (id …)`, and the email should
arrive at `daneofearth@gmail.com` within a minute, from
`WaveCenter <noreply@wavecenter.com>`. If it prints
`Brevo refused the email (HTTP 400): … sender … not valid`, step 1d (or 1c)
is not finished yet. `HTTP 401` with "unrecognised IP address" means step 2c;
`HTTP 401` "Key not found" means the key was pasted wrong. If Brevo says the
account is not yet activated for sending, that is Brevo's own check on new
accounts: write to Brevo support from the Brevo page and ask them to
activate transactional email.

---

## Step 4. Send sign-in links through Brevo (Supabase custom SMTP)

1. Open [supabase.com/dashboard/project/dewzjgnydxwwblfuvyhb/auth/smtp](https://supabase.com/dashboard/project/dewzjgnydxwwblfuvyhb/auth/smtp)
   (Authentication → Emails → **SMTP Settings**).
2. Turn on **Enable custom SMTP** and fill in:

   | Field | Value |
   |---|---|
   | Sender email address | `noreply@wavecenter.com` |
   | Sender name | `WaveCenter Admin` |
   | Host | `smtp-relay.brevo.com` |
   | Port number | `587` |
   | Username | the SMTP **Login** from step 2b, exactly as Brevo shows it |
   | Password | the SMTP key from step 2b (`xsmtpsib-…`) |

   Leave the minimum interval as it is.
3. Click **Save changes**.
4. Raise the sending limit. Open
   [supabase.com/dashboard/project/dewzjgnydxwwblfuvyhb/auth/rate-limits](https://supabase.com/dashboard/project/dewzjgnydxwwblfuvyhb/auth/rate-limits)
   (Authentication → **Rate Limits**). Set **Rate limit for sending emails**
   to `100` per hour. Click **Save changes**. Supabase allows a higher limit
   only once custom SMTP is on. Brevo's free plan allows about 300 a day
   across both kinds of email, members' messages included.

**Check it.** In a private browser window, open
[app.wavecenter.com](https://app.wavecenter.com), ask for a sign-in link to
your own address, and open it in that same window. The email should come from
**WaveCenter Admin &lt;noreply@wavecenter.com&gt;**, and the link should sign
you in.

**If sign-in emails stop arriving**, switch it back: open the SMTP Settings
page again, turn **Enable custom SMTP** off, and click **Save changes**.
Supabase's built-in sender takes over again at once. Then check the six
fields above, most often the password (the SMTP key, not the API key), the
login or the port.

Supabase has one sender name for every account email it sends. It is
**`WaveCenter Admin`** for all of them, the reset-password email included
(Dane's "A" on WC-257, 2026-11-27, replacing "WaveCenter" chosen on
2026-11-02). If the SMTP page already says `WaveCenter`, change only that one
field and click **Save changes**.

---

## Step 5. Give the three account emails WaveCenter's look

All three emails Supabase sends for WaveCenter accounts share one look: the
water-drop picture as the background, the logo and the WaveCenter name at
the top, and the words and button inside a rounded pod of 75%-opaque white
(WC-257). Each design lives in a file in
[`supabase/templates/`](../supabase/templates/), and its subject in
[`supabase/config.toml`](../supabase/config.toml). The local test stack reads
them from there. This step does not need step 4, but until step 4 is done the
emails still come from Supabase's own address.

**This step is automatic on merge (WC-271).** Whenever a pull request changes
a file in `supabase/templates/` or `supabase/config.toml`, the relay, just
before it merges on Dane's `merge`, sends the three designs, their subjects and
the sender name (**WaveCenter Admin**) to the live Supabase project and reads
every one back (`scripts/pre_merge.mjs`). It sends what `main` will hold
after the merge, not the branch's own copy, so a branch that started before
another email change merged cannot put an older design back. It checks the
token and reads the emails before the database step runs, so a pull request
that cannot send its emails changes nothing on live; the push itself comes
after the database step. If anything fails, nothing is merged and the ticket
gets a note saying which field or error stopped it. Nothing is pasted by hand
any more.

It uses a Supabase **personal access token** (a key that lets a program change
Supabase settings for Dane's account), kept in Doppler `dev` as
`SUPABASE_ACCESS_TOKEN`; see [INFRASTRUCTURE.md](INFRASTRUCTURE.md).

Two commands, run by an agent session on the Mac Mini:

- `npm run emails:check` (read-only): one line per field, three subjects,
  three designs and the sender name, each `matches` or `DIFFERS`. Exit 0 all
  match, 3 something differs, 1 could not tell.
- `npm run emails:push`: sends this folder's copy and reads it back. For the
  **first sync** (the designs merged in WC-257 before this existed) and for
  repairs, e.g. after someone edits a template in the Supabase dashboard.

Which emails, for reference:

| Template in Supabase | Subject | File |
|---|---|---|
| **Confirm signup** | `Confirm your WaveCenter email` | [`confirmation.html`](../supabase/templates/confirmation.html) |
| **Change email address** | `Confirm your new WaveCenter email address` | [`email_change.html`](../supabase/templates/email_change.html) |
| **Reset password** | `Reset your WaveCenter password` | [`recovery.html`](../supabase/templates/recovery.html) |

The SMTP host, password and rate limits are never pushed: those stay as set
by hand in step 4.

**Check it.** Open [app.wavecenter.com/forgot-password](https://app.wavecenter.com/forgot-password),
type your own address and click the button. The email should come from
**WaveCenter Admin** (once step 4 is done), show the water-drop background
with the logo and the white pod, and its **Set a new password** button
should open WaveCenter's set-a-new-password page.

---

## Last check: a message from the Members page

1. Open [app.wavecenter.com/members](https://app.wavecenter.com/members).
2. Send yourself a message.
3. The form should say it was sent (not "saved but not emailed"), and the
   email should arrive at your inbox from `noreply@wavecenter.com`.

## Changing a key later

**The API key:** make a new one in Brevo (step 2a), replace `BREVO_API_KEY`
in Doppler `dev` and `prd` and in Vercel, redeploy Vercel (3c), run
`npm run email:test`, then delete the old key in Brevo.

**The SMTP key:** make a new one (step 2b), paste it as the password on
Supabase's SMTP Settings page (step 4), send yourself a sign-in link, then
delete the old key in Brevo.

## Switching back

- **Sign-in emails, at once:** turn **Enable custom SMTP** off (step 4).
  Supabase's built-in sender takes over; only members of the Supabase
  organisation receive them.
- **Members' messages:** delete `BREVO_API_KEY` from Vercel and redeploy.
  Messages are still saved, and the form says plainly they were not emailed.
- **Back to Resend, if its paid plan is chosen later:** that is a code change
  (`app/lib/mailer.ts` sends through Brevo's address), so file it as a ticket.
  Resend's DNS records and key were never added, so nothing of Resend's needs
  removing first.
