const express = require("express");
const path = require("path");
const fs = require("fs/promises");
const crypto = require("crypto");

try {
  process.loadEnvFile(path.join(__dirname, ".env"));
} catch {
  console.warn("No .env file found; DATAWEBOT_API_KEY must be set in the environment.");
}

const { searchProducts } = require("./datawebot");

const app = express();
const PORT = process.env.PORT || 3000;

const STORES = [
  { name: "Walmart", site: "walmart.com" },
  { name: "Amazon", site: "amazon.com" },
  { name: "Best Buy", site: "bestbuy.com" },
  { name: "Target", site: "target.com" },
];

// ---------------------------------------------------------------- cache
// One file per (store, query) in cache/, valid for 1 hour. A cache hit costs no credits.
const CACHE_DIR = path.join(__dirname, "cache");
const CACHE_MS = 60 * 60 * 1000;

function cacheFile(site, query) {
  const hash = crypto.createHash("sha1").update(`${site}|${query.toLowerCase()}`).digest("hex").slice(0, 16);
  return path.join(CACHE_DIR, `${site}-${hash}.json`);
}
async function readCache(site, query) {
  try {
    const entry = JSON.parse(await fs.readFile(cacheFile(site, query), "utf8"));
    return Date.now() - entry.savedAt < CACHE_MS ? entry : null;
  } catch {
    return null;
  }
}
async function writeCache(site, query, response) {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const entry = { savedAt: Date.now(), site, query, response };
  await fs.writeFile(cacheFile(site, query), JSON.stringify(entry, null, 2));
}

// ---------------------------------------------------------------- picking a product
function words(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 1)
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
}
// Title must contain every query word. Some shops truncate titles ("... Standing Desk ..."),
// so for a truncated title the words of the product URL's path count too.
function matches(title, query, url) {
  let text = title;
  if (/(\.\.\.|…)\s*$/.test(title) && url) {
    try {
      text += " " + new URL(url).pathname;
    } catch {}
  }
  const t = new Set(words(text));
  return words(query).every((w) => t.has(w));
}

// Price may come as a number, a string like "$129.99", or an object.
// No currency given => USD.
function readPrice(p) {
  const raw = p.price;
  let amount = raw;
  let currency = p.currency;
  if (raw && typeof raw === "object") {
    amount = raw.amount ?? raw.value ?? raw.current ?? raw.price;
    currency = raw.currency ?? currency;
  }
  if (typeof amount === "string") amount = Number(amount.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { price: amount, currency: currency || "USD" };
}

// Seller name when datawebot gives one. marketplace: true => third-party seller,
// false => sold by the store itself (name defaults to the store), null => unknown.
function sellerOf(p, store) {
  const name = (p.seller && typeof p.seller === "object" ? p.seller.name : p.seller) || null;
  const marketplace = typeof p.marketplace === "boolean" ? p.marketplace : null;
  return { seller: name || (marketplace === false ? store.name : null), marketplace };
}

// First organic (non-sponsored) product with a USD price whose title contains every
// word of the query. No such product => null (shown as "not found").
function pickProduct(response, store, query) {
  const products = (response?.data?.products || []).filter((p) => !p.sponsored);
  const hit = products
    .map((p) => ({ p, priced: readPrice(p) }))
    .find((x) => x.priced && x.priced.currency.toUpperCase() === "USD" && matches(x.p.title || x.p.name || "", query, x.p.url));
  if (!hit) return null;
  const { p, priced: pr } = hit;
  return {
    title: p.title || p.name,
    price: pr.price,
    currency: "USD",
    ...sellerOf(p, store),
    url: p.url || p.link || p.product_url || null,
  };
}

// ---------------------------------------------------------------- one store
async function searchStore(store, query) {
  let cached = true;
  let entry = await readCache(store.site, query);
  try {
    if (!entry) {
      // Cache-only mode for testing: never spend credits.
      if (process.env.DATAWEBOT_OFFLINE === "1") throw new Error("not in cache (offline mode, no search made)");
      cached = false;
      const response = await searchProducts({ query, site: store.site });
      await writeCache(store.site, query, response);
      entry = { savedAt: Date.now(), response };
    }
    const product = pickProduct(entry.response, store, query);
    const asOf = entry.response?.meta?.as_of || new Date(entry.savedAt).toISOString();
    if (!product) return { store: store.name, ok: false, status: "not_found", cached, asOf };
    return { store: store.name, ok: true, status: "found", ...product, cached, asOf };
  } catch (err) {
    console.warn(`[${store.name}] ${err.message}`);
    return { store: store.name, ok: false, status: "error", error: err.message, cached: false };
  }
}

// ---------------------------------------------------------------- routes
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/search", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().replace(/\s+/g, " ") : "";
  if (q.length < 2) return res.status(400).json({ error: "Search query (?q=) must be at least 2 characters" });
  if (q.length > 200) return res.status(400).json({ error: "Query too long" });

  try {
    const rows = await Promise.all(STORES.map((s) => searchStore(s, q)));
    // Stores with a price first (cheapest first), then stores without one.
    const results = [...rows.filter((r) => r.ok).sort((a, b) => a.price - b.price), ...rows.filter((r) => !r.ok)];
    // Oldest read time across stores, so "prices as of" never overstates freshness.
    const asOf = results.map((r) => r.asOf).filter(Boolean).sort()[0] || null;
    res.json({ query: q, asOf, cheapest: results.find((r) => r.ok) || null, results });
  } catch (err) {
    console.error("search failed:", err);
    res.status(500).json({ error: "Search failed" });
  }
});

app.listen(PORT, () => {
  console.log(`Price comparison app running at http://localhost:${PORT}`);
});
