# Zernio Conversions API for server-side Google Tag Manager

A tag template for a Google Tag Manager **server** container. It sends the GA4 events your container already receives to [Zernio](https://zernio.com), and Zernio forwards them server-side to every ad platform you connected: Meta, Google Ads, TikTok, LinkedIn, Pinterest, Snapchat, Reddit, X, Microsoft Advertising and the others on [Platforms](https://docs.zernio.com/products/conversions-api/platforms). One tag replaces one tag per network.

For a web container, use the [Zernio Tracking Tag](https://github.com/zernio-dev/gtm-template) instead.

## Set it up

1. In Zernio, connect your ad accounts and create a [forwarding rule](https://docs.zernio.com/conversions/create-forwarding-rule) for the events you want each one to get.
2. Create an API key under **Settings**, **API keys**. Limit it to the profile and turn off the resource groups it does not need: anyone who can edit the container can read it.
3. In the server container, add a tag from this template with the key and the profile ID, and fire it on the GA4 client's events (for example **Client Name equals GA4**).
4. Send a test with **Test code** filled in, check it in each platform's test tool, then clear the field and publish.

## What it sends

Each event goes to [`POST /v1/events`](https://docs.zernio.com/conversions/send-events) as one event:

| Zernio field | From the GA4 event |
|---|---|
| `eventName` | `event_name` under its standard name (`purchase` is `Purchase`, `generate_lead` is `Lead`, `add_to_cart` is `AddToCart`...). Others are skipped unless **Also send GA4 events with no standard name** is on |
| `eventId` | `transaction_id` for a purchase, so the order dedupes with the Zernio tag and store connections; otherwise `event_id`, else a generated id |
| `value`, `currency`, `items` | `value`, `currency`, `items` |
| `sourceUrl` | `page_location` |
| `user` | `user_data` (email, phone, name, address), `user_id`, `ip_override`, `user_agent`, `client_id`, the Zernio tag's `_zid` cookie |
| `user.clickIds` | `gclid`, `gbraid`, `wbraid`, `fbclid`, `ttclid`, `msclkid`, `li_fat_id` and the other click ids in `page_location`, plus the `_fbc`, `_fbp`, `_ttp`, `_scid` cookies |
| `consent` | Consent Mode from the request (`gcd`, or `gcs`) |

Zernio hashes identifiers before any platform sees them, so plain text matches best. When `user_data` has only `sha256_email_address` or `sha256_phone_number`, or a plain field holds a SHA-256 digest, the tag sends it as `emailSha256` or `phoneSha256`, and Zernio passes it on without hashing it again. Hashed names and addresses are not read.

Each request carries `source: "sgtm"` and the user agent `Zernio-sGTM-Template/1.0`, so Zernio can count the events sent through this template. They are stored with source `api`, like any `POST /v1/events` call.

## Consent

With **Skip events whose ad_storage or ad_user_data consent is denied** on (the default), a denied event never leaves the container. Every event that is sent carries its consent signals, and Zernio applies your profile's consent settings on top. Give the tag the visitor's country (**Visitor country**) so Zernio can apply EEA, UK and Swiss rules.

## Do not count events twice

If the Zernio tag, a network's own server tag or a store connection already sends an event, do not also send it here, unless both copies share the same event id. Purchases share the order id. For other events, set a GA4 `event_id` parameter in your web tags with the id your pixels send: without one, each event here gets a new id and the platforms count it twice.

A value, currency or item price the API would refuse (not a number, not a three-letter code) is left out of the event rather than failing it.

## Development

`src/` holds the template's parts. `npm run build` writes `template.tpl`, `npm test` runs the sandboxed code in Node with Tag Manager's APIs mocked, and `npm run check` fails when `template.tpl` is out of date. Scenarios for the Template Editor's **Tests** tab are in `src/tests.yaml`.

## License

Apache 2.0, see [LICENSE](LICENSE).
