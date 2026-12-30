# Light Control

A Star Trek style page for controlling Oasis lights: power, brightness, white, color and groups. It is one static page that talks to the Oasis cloud from your browser. No server, no database. Unofficial, and not connected to Oasis.

## Two ways to sign in

**With your Oasis account.** The page asks for the email and password from the Oasis app. Nothing secret is stored in this repo or on the site. In **Settings > Pages**, choose **Deploy from a branch**, `main`, `/docs`.

**With a login you choose.** The page asks for your own name and password, which unlock the Oasis sign-in.

1. In **Settings > Secrets and variables > Actions**, add `APP_USER`, `APP_PASSWORD`, `OASIS_EMAIL` and `OASIS_PASSWORD`. For a second person, also add `APP_USER_2` and `APP_PASSWORD_2`.
2. In **Settings > Pages**, set **Source** to **GitHub Actions**.
3. In **Actions > Publish the page**, press **Run workflow**. Run it again only when a login or the page changes.

What to know about the second way:

- Anyone can download the locked Oasis sign-in from the site and try to guess the app password on their own computer, with no limit on tries. Use a random one of at least 20 characters: `openssl rand -base64 24`. The build refuses short ones.
- Whoever signs in could also read the Oasis email and password.
- Changing an app password doesn't lock copies someone already downloaded. If one leaks, change the Oasis password too.

## Try it on your computer

    python3 -m http.server 8787 --bind 127.0.0.1 --directory docs    # then http://localhost:8787/?demo for pretend lights
    node --test tests/*.mjs

For your own login, copy `.env.example` to `.env`, fill it in, run `node tools/build.mjs`, and serve `site` instead of `docs`.

## Good to know

- You stay signed in on each phone or computer until you sign out. That sign-in is stored in the browser, where other pages on the same `github.io` address could read it.
- Groups, your own presets and the last color sent are saved per browser, so two phones don't share them. The lights don't report custom colors back.
- The six white presets copy the ones in the Oasis app, which are fixed there. Saved presets exist only in this page.
- The color format comes from https://github.com/ljohn2/RGB-for-oasis
