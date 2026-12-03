# undulate

This is the website for undulate, Jasmin's event production and curation company. The plan and all the decisions behind it are in [`docs/PLAN.md`](docs/PLAN.md). The rules for design variations are in [`docs/GENERATOR.md`](docs/GENERATOR.md), and the brief for the generator is [`docs/BRIEF.md`](docs/BRIEF.md). The generator itself is the design skill in [`.claude/skills/undulate-design/`](.claude/skills/undulate-design/SKILL.md), with references in [`design/inspiration/`](design/inspiration/README.md).

**Stack:** Astro (static) · Keystatic (browser editor at `/keystatic`) · Cloudflare Workers · Plausible

## Develop

```bash
npm install
npm run dev
```

- The site runs at http://localhost:4321.
- The editor runs at http://localhost:4321/keystatic. In development it edits the files in `src/content` directly.
- `npm run build` creates a production build, and `npm run check` type-checks the project.
- `npm run design:check [url]` checks a running build for layout faults, third-party requests and cookies, and `npm run design:sheet` makes a contact sheet comparing directions.
- `npm run placeholders` generates labelled placeholder images for any image path that is referenced in the content but missing on disk.

## Where things live

| Path | What |
|---|---|
| `keystatic.config.ts` | Editor fields: the content model |
| `src/content.config.ts` | The same model as Astro schemas. **Keep it in sync with `keystatic.config.ts`.** |
| `src/content/projects/*.mdoc` | Projects (front matter plus the write-up) |
| `src/content/specialties/*.yaml` | Services: each specialty belongs to a pillar (production or curation) |
| `src/content/company-formats/*.yaml` | The "Events for companies" list |
| `src/content/pages/` | Site settings and homepage copy (`settings.yaml`), About, Impressum, Datenschutz |
| `src/assets/` | Images uploaded through the editor |
| `src/lib/content.ts` | Data layer: every page reads content through this |
| `src/components/`, `src/layouts/`, `src/styles/` | Presentation: what design variations change |

Content status: **bananas are berries** and **Future Boutique** are real series (their flyers are real; the write-ups are placeholders). The other three projects are fictional samples, marked `[Sample project]`, to be replaced by Jasmin's 4 to 6 launch projects. All other images are placeholders.

## Deploy (Cloudflare)

The site is the Cloudflare Worker **`undulate`** (https://undulate.patrickscocoon.workers.dev) on the Workers Free plan, connected to this repo with Workers Builds. The pages are static files, which Cloudflare serves free and without limit; only the Keystatic editor (`/keystatic` and `/api/keystatic`) runs as Worker code, within the free plan's 100,000 requests a day. Cloudflare adds no badge. Settings live in `astro.config.mjs` (the Cloudflare adapter) and `wrangler.jsonc`; the adapter writes the full Worker config into `dist/server/wrangler.json` at build time.

- **Production branch:** `main`. Every commit to `main`, including each save in Keystatic, rebuilds the live site in about two minutes.
- **Previews:** every other branch and pull request gets a Preview URL, `<preview-name>-undulate.<subdomain>.workers.dev`, which Cloudflare posts on the pull request. Design variants are reviewed this way: open a **draft** PR from the design branch into `main` and don't merge it. The editor doesn't work on Preview URLs (see below).
- **Images** are resized at build time (`imageService: 'compile'`), so no paid image service is involved.
- **`npm run dev`** runs without the adapter, in plain Node, because Keystatic's local mode writes files to disk. `npm run build` then `npm run preview` runs the real Cloudflare runtime locally; put the Keystatic secrets in a `.dev.vars` file (git-ignored) to test the editor's login there.

### Set up Cloudflare (once)

1. Create a free account at https://dash.cloudflare.com/sign-up.
2. Go to **Workers & Pages → Create application**, choose **GitHub**, authorise Cloudflare, and pick `patshub65/undulate`.
3. Configure the project: **Project name** `undulate` (it must match `name` in `wrangler.jsonc`), **Build command** `npm run build`, **Deploy command** `npx wrangler deploy` (the default). Then **Save and Deploy**.
4. Note the live address it shows. It is **https://undulate.patrickscocoon.workers.dev**.
5. Add the variables below, then redeploy (**Deployments**, or push a commit).
6. Add the new callback URL to the GitHub App (see Keystatic below).

### Environment variables

Cloudflare keeps build-time and runtime variables apart, so they go in two places in the Worker's **Settings**:

| Variable | Where | Value |
|---|---|---|
| `KEYSTATIC_GITHUB_CLIENT_ID` | **Variables and Secrets** (runtime), as a *Secret* | From the GitHub App (see below) |
| `KEYSTATIC_GITHUB_CLIENT_SECRET` | **Variables and Secrets**, as a *Secret* | From the GitHub App |
| `KEYSTATIC_SECRET` | **Variables and Secrets**, as a *Secret* | Any long random string (40+ characters) |
| `PUBLIC_KEYSTATIC_GITHUB_APP_SLUG` | **Build → Build variables and secrets** | The GitHub App's slug, the `<slug>` in `github.com/apps/<slug>` |
| `SITE_URL` | **Build → Build variables and secrets** | The live URL: the `workers.dev` address for now, then the final domain |
| `PUBLIC_PLAUSIBLE_DOMAIN` | **Build → Build variables and secrets** | The domain as registered in Plausible |

Build variables are fixed into the site when it builds, so redeploy after changing them. The same values as on Netlify work: copy them over.

### Keystatic (the editor at `/keystatic`)

Production builds store content in GitHub, and local dev edits the files on disk (see `keystatic.config.ts`). Keystatic's automatic "Create GitHub App" screen only appears in GitHub mode, so local dev never shows it. Create the app by hand instead:

1. On GitHub, go to **Settings → Developer settings → GitHub Apps → New GitHub App** and fill in:
   - **Homepage URL:** the live URL.
   - **Callback URL:** `https://<live domain>/api/keystatic/github/oauth/callback`. An app can hold several callback URLs, so add one for each domain the editor should work on.
   - **Request user authorization (OAuth) during installation:** on.
   - **Webhook:** off.
   - **Repository permissions:** Contents *Read and write*, Pull requests *Read and write*.
   - **Where it can be installed:** only on this account.
2. On the app page, copy the **Client ID**, generate a **client secret** and note the **slug**. Put them in the Cloudflare variables above.
3. Under **Install App**, install it on this repo only.
4. Redeploy. Then open `https://<live domain>/keystatic` and log in with GitHub. A save commits to `main`, and Cloudflare rebuilds.

The editor only works on the domains listed as callback URLs, so it doesn't work on Preview URLs.

**Jasmin's step-by-step guide,** from creating a GitHub account to editing and checking the site: [`docs/EDITING.md`](docs/EDITING.md).

### Before Jasmin uses it, and before launch

1. **Jasmin's account:** once she has sent her GitHub username, give it write access to this repo (**Settings → Collaborators → Add people**). She then follows [`docs/EDITING.md`](docs/EDITING.md).
2. **Daily rebuild:** create a Cloudflare Deploy Hook (**Settings → Build → Deploy Hooks**, branch `main`) and POST to it once a day, for example from a scheduled GitHub Action, so that past events leave the "Coming up" strip. A small script on the page already hides past events between builds.
3. **Domain:** add Jasmin's domain to Cloudflare and attach it to the Worker (**Settings → Domains & Routes → Add → Custom domain**). Then update `SITE_URL` and add the domain's callback URL to the GitHub App.
4. **Netlify:** once the Cloudflare site works, delete the old Netlify project and `netlify.toml`.

## Compliance (Germany)

The site is set up so that no cookie banner is needed:

- Fonts are self-hosted only: put the files in `public/fonts/` and add `@font-face` rules.
- No third-party embeds (Instagram, Spotify, YouTube). Link to them instead.
- Plausible is the only external script, and it's cookieless.

Impressum and Datenschutz must contain real text before launch.
