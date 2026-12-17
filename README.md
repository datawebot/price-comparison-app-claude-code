# Price comparison app, built with Claude Code

Type a product, see its price at **Walmart, Amazon, Best Buy and Target**, cheapest first. Claude Code built it in four prompts. The prices come from the [datawebot](https://www.datawebot.com/?ref=gh-price-app) MCP server, one search per store.

![The app showing a standing desk converter at four stores, cheapest at Target](docs/screenshot.png)

Watch the build: **[I Built a Price Comparison App with Claude Code (Real Store Prices)](https://youtu.be/1p1Js8fBjX0)**. In the recording, Claude Code's own scraper got a price from 1 of the 4 stores. With datawebot it got 4 of 4.

## Quick start

You need Node 20.12 or newer and a datawebot API key. Sign-up is free by email and new accounts get 200 free credits: [datawebot.com](https://www.datawebot.com/?ref=gh-price-app).

```bash
git clone https://github.com/datawebot/price-comparison-app-claude-code.git
cd price-comparison-app-claude-code
cp .env.example .env        # then paste your key after DATAWEBOT_API_KEY=
npm install && npm start
```

Open http://localhost:3000 and search for something like `standing desk converter`.

## How it works

- `server.js`: Express server with one endpoint, `GET /api/search?q=`. It searches the four stores in parallel, keeps the first organic result whose title contains every word you typed, and sorts by price.
- `datawebot.js`: a small client for datawebot's MCP endpoint (`https://mcp.datawebot.com/mcp`) over plain HTTP JSON-RPC. It calls the `search_products` tool with `site` set to each store, and polls `get_results` when a search is still working.
- `public/index.html`: the page. Plain HTML and JavaScript, no build step.
- `cache/`: each store's result is saved for 1 hour, so repeating a search costs nothing.

Listings sold by a third party get a "marketplace seller" badge, so you don't compare a marketplace price with the store's own. A price with no currency is treated as USD.

Set `DATAWEBOT_OFFLINE=1` to answer only from the cache and never spend credits.

## The four prompts

These are the exact prompts from the video, run in an empty folder with Claude Code.

**1. Build it with sample data**

```text
Build a small price comparison web app in this folder. A search box at the top: you type a product (like "standing desk converter") and it shows a table of that product's price at 4 US stores: Walmart, Amazon, Best Buy and Target. Columns: store, product title, price (USD), seller, link. Cheapest row first and highlighted green. Use Node with Express for a tiny server (server.js, a /api/search?q= endpoint) and one static index.html with plain JS and clean dark styling. For now return sample data from the API so I can see the UI. Plan first, then build it, then start it on port 3000 and check that /api/search?q=test works.
```

**2. Real prices, its own scraper**

```text
Looks good. Now replace the sample data with real prices: for the search term, fetch the search results pages of walmart.com, amazon.com, bestbuy.com and target.com from the server and parse the first matching product's title, price and link from each. Then test it with "standing desk converter" and tell me how many of the 4 stores returned a real price. Don't use any paid service or API key for this.
```

**3. Switch to the datawebot connector**

```text
Use the datawebot connector instead of scraping the stores yourself. First, try its search_products tool once on walmart.com for "standing desk converter" so you can see the result format. Then change server.js so /api/search calls datawebot's MCP endpoint over HTTP (https://mcp.datawebot.com/mcp, JSON-RPC tools/call with search_products, one call per store: walmart.com, amazon.com, bestbuy.com, target.com, run in parallel). The key is in .env as DATAWEBOT_API_KEY; send it as "Authorization: Bearer <key>". Never print or cat .env or the key. If a result has a price but no currency, treat it as USD. Cache each store's result to a cache/ folder for 1 hour so repeat searches cost nothing. Budget: use at most 50 datawebot credits in total while building and testing; check get_account before and after. Test with "standing desk converter" and tell me how many of the 4 stores returned a price.
```

**4. Polish**

```text
Final polish: show the cheapest price big at the top ("Cheapest: $X at Store"), add a small "marketplace seller" badge when a listing isn't sold by the store itself, show a "prices as of <time>" line from the result timestamp, and a clear "not found" row for any store with no match. Keep the same dark style. Don't make any new datawebot searches for this; use the cached result to check it.
```

## Limits

- **Today's prices only.** Each search reads the store live. There's no price history and no alerts.
- **Check the matches.** The app takes the first result whose title contains your words. It can pick a related product (in the video, Best Buy's closest match was a full electric desk rather than a converter).
- **Searches cost credits.** Each store search is 5 credits, so one new query is up to 20. Failed searches are free, and cached repeats within an hour cost nothing.
- **US stores, USD.**

## License

MIT. Built by datawebot.
