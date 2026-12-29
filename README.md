# Living Water Presentation

Live song and Bible presentation app for Living Water Church.

The operator screen builds the service order and advances slides. It requires the church operator password, checked on the server. The projector screen is public: phones and the display follow live lyrics or Tongan Bible verses without signing in.

Live slides on the phone channel are signed with that same password. Knowing the MQTT topic is not enough to push slides.

## Live

- Operator (password): `npm start`, then http://127.0.0.1:3000/
- Projector / phones (public): `/present.html` on **that same host**

https://jtuakalau12.github.io/lwchurch/ is only the public follow landing. GitHub Pages cannot check a password, so it cannot run the operator. There is no public operator URL yet: Grok Build `publish-app` refuses this repository because it uses Git SHA-256.

Open the projector from the same `npm start` host as the operator (`http://127.0.0.1:3000/present.html`) so phones can verify the signed live channel. The Pages projector cannot fetch the signing key.

## Operator password

Set `ADMIN_PASSWORD` in the host environment (in Grok Build: [Apps → App Secrets](https://cursor.com/dashboard/apps/security/secrets)). Pick any church password and rotate it there when you need to. Do not put the password in the page, the repo, or chat.

### Forgot the password

There is no email reset. It is one shared church password.

Set a new value for `ADMIN_PASSWORD` in [Apps → App Secrets](https://cursor.com/dashboard/apps/security/secrets), then sign in with that new password. Changing it also issues a new live-slide signing key; phones that open `/present.html` on the same host pick up the new key automatically.

Locally, replace `.local-admin-password` or start the server with a new `ADMIN_PASSWORD`. If `ADMIN_PASSWORD` is unset, the server writes a password to `.local-admin-password` (gitignored).

```bash
ADMIN_PASSWORD='your-church-password' npm start
```

Then visit:

- Operator: http://127.0.0.1:3000/
- Projector: http://127.0.0.1:3000/present.html

Click **Open projector**, move that window to the display, and press `F` for fullscreen.

## Use in a service

1. Sign in on the operator URL.
2. Add songs or a Bible reference to the service order.
3. Click an item, then use **Next** / **Previous** or the arrow keys.
4. Use **Logo**, **Blank**, or **Black** between items.

Bible search accepts English or Tongan references, for example `John 3:16`, `Sione 3.16`, and `Mātiu 6:16-18`.

Built-in hymns are public domain. Custom songs saved in the editor stay in that browser.

## Bible text

The Tongan Bible is **Ko e Tohi Tapu Kātoa**, Revised West Version, translated by James Baxley and published by [eBible.org](https://ebible.org/ton/). It is public domain.

The source text lives in `data/bible.json`, copied from the Living Water ministry Bible reader.
