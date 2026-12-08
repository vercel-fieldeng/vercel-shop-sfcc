# Vercel Shop for Salesforce Commerce Cloud

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fvercel-fieldeng%2Fvercel-shop-sfcc&project-name=vercel-shop-sfcc&repository-name=vercel-shop-sfcc&demo-title=Vercel%20Shop%20for%20Salesforce%20Commerce%20Cloud&demo-description=Production-ready%20Salesforce%20Commerce%20Cloud%20storefront%20on%20Next.js&demo-url=https%3A%2F%2Fdemo-sfcc-shop-default.vercel.zone&env=SFCC_SHORTCODE%2CSFCC_ORGANIZATIONID%2CSFCC_SITEID%2CSFCC_CLIENT_ID%2CSFCC_SECRET&envDescription=The%20values%20that%20connect%20the%20storefront%20to%20your%20Salesforce%20Commerce%20Cloud%20instance.&envLink=https%3A%2F%2Fdemo-sfcc-shop-docs.vercel.zone%2Fdocs%2Freference%2Fenv-vars)

Agent-ready commerce, powered by Salesforce Commerce Cloud, Next, and Eve. Salesforce Commerce Cloud (SFCC) owns commerce through its Shopper APIs, Next.js owns the app, and Eve owns the agent; [AGENTS.md](AGENTS.md) defines each owner's boundaries.

Documentation is at [demo-sfcc-shop-docs.vercel.zone](https://demo-sfcc-shop-docs.vercel.zone).

## Getting Started

1. Create a new project with pnpm 12 and Node.js 26:

```sh
pnpm create next-app@latest my-store --example https://github.com/vercel-fieldeng/vercel-shop-sfcc
```

The project includes the Shop skills for your agent in `.agents/skills/`.

2. Add your SFCC connection settings:

```sh
cp .env.example .env.local
```

```
SFCC_SHORTCODE=your-short-code
SFCC_ORGANIZATIONID=f_ecom_xxxx_001
SFCC_SITEID=your-site-id
SFCC_CLIENT_ID=your-slas-client-id
SFCC_SECRET=your-slas-client-secret
```

`SFCC_SECRET` is a private SLAS client's secret. For a public client, leave it empty and set `SFCC_REDIRECT_URI` to a redirect URI registered on the client.

A short code of the form `<host>/scapi` makes the storefront call the Shopper APIs on that host instead of Salesforce's.

3. Start the development server:

```sh
pnpm dev
```

For local HTTPS, install [Portless](https://portless.sh) globally with `pnpm add -g portless`, then run `pnpm dev:portless`.

## Features

Salesforce Commerce Cloud

- Products, collections, search, sorting, and filters by color, size, price, and availability from Shopper Products and Shopper Search
- Guest shopper sessions through SLAS, with an optimistic cart and discount codes on Shopper Baskets
- Customer accounts on SLAS and Shopper Customers: create an account, sign in, edit the profile, password, and addresses, and see order history; a guest's cart follows them in
- Checkout and order confirmation on Shopper Baskets and Shopper Orders; no payment is taken
- Related products from Shopper Products, and policies and content pages from Shopper Experience

Next.js

- Next.js 16 App Router, React 19, React Compiler, Tailwind CSS 4, shadcn/ui
- Partial prerendering with tagged caches, refreshed on request through `POST /api/revalidate`
- Markdown representations, `/llms.txt`, Schema.org data, sitemap, and robots for answer engines
- A Universal Commerce Protocol endpoint for outside agents, over MCP: catalog search, product lookup, and store questions, opt-in
- Single-locale storefront by default; the `enable-i18n` skill adds next-intl

Eve

- Shop Agent for product discovery, cart updates, and policy questions in a side drawer, opt-in
- Catalog reads and cart changes through the same SFCC data layer as the pages

Password reset emails and saved payment methods are not part of customer accounts.

Bot protection is disabled by default. Set `botid.isEnabled` to `true` in `lib/config/index.ts` on Vercel to check sign-in, registration, password change, place order, cart changes, and Shop Agent with [Vercel BotID](https://vercel.com/docs/botid), and add the Vercel Firewall rate limits in the [Accounts guide](https://demo-sfcc-shop-docs.vercel.zone/docs/anatomy/accounts#bot-protection) before taking real customers.

The agent endpoint is disabled by default. Set `ucp.isEnabled` to `true` in `lib/config/index.ts` to serve `/.well-known/ucp` and `/api/ucp/mcp`, set `UCP_CART_SECRET`, and add its Vercel Firewall rate limits from the [Agent Endpoint guide](https://demo-sfcc-shop-docs.vercel.zone/docs/anatomy/ucp) before taking public traffic. Outside agents can search the catalog, ask about the store, build a cart, and start a checkout; the shopper always pays in the browser, from a link the agent passes on. The link copies the agent's cart into the shopper's own cart; the shopper never shares a session with the agent or with anyone else who opens it. It places no orders and has no order tools.

Shop Agent is disabled by default. Set `agent.isEnabled` to `true` in `lib/config/index.ts` and follow the [Shop Agent guide](https://demo-sfcc-shop-docs.vercel.zone/docs/anatomy/agent) to configure AI Gateway access, turn on bot protection, and review privacy and spending safeguards before enabling public chat.

## Skills

Shop skills guide coding agents through common storefront work. They ship in `.agents/skills/`, and Claude Code reads them through the `.claude/skills` symlink.

| Skill              | Description                                                  |
| ------------------ | ------------------------------------------------------------ |
| `build-shop`       | Build or adapt storefront routes with Vercel Shop patterns   |
| `enable-analytics` | Add Vercel Analytics, Speed Insights, and Google Tag Manager |
| `enable-i18n`      | Locale-prefixed URL routing and next-intl message catalogs   |

## License

MIT
