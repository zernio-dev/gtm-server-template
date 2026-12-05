// Runs the template's sandboxed code in Node with the sandbox APIs mocked, as Tag Manager would run it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tpl = readFileSync(new URL('../template.tpl', import.meta.url), 'utf8');
const section = (name) => tpl.split(`___${name}___`)[1].split(/\n___[A-Z_]+___/)[0].trim();
const code = section('SANDBOXED_JS_FOR_SERVER');
const permissions = JSON.parse(section('SERVER_PERMISSIONS'));
const parameters = JSON.parse(section('TEMPLATE_PARAMETERS'));
const info = JSON.parse(section('INFO'));

const NOW = 1790000000123;
const PROFILE = '66a1f0c2a4b9d3e8f1a2b3c4';

async function run({ eventData, cookies = {}, data = {}, status = 202, fail = false }) {
  const calls = { requests: [], success: 0, failure: 0, logs: [] };
  const apis = {
    generateRandom: () => 42,
    getAllEventData: () => structuredClone(eventData),
    getCookieValues: (name) => (cookies[name] ? [cookies[name]] : []),
    getTimestampMillis: () => NOW,
    getType: (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v),
    JSON,
    logToConsole: (...args) => calls.logs.push(args),
    makeNumber: Number,
    makeString: String,
    Math,
    Object: { keys: Object.keys },
    parseUrl: (url) => {
      let parsed;
      try { parsed = new URL(url); } catch { return undefined; }
      const searchParams = {};
      for (const [k, v] of parsed.searchParams) searchParams[k] = k in searchParams ? [].concat(searchParams[k], v) : v;
      return { searchParams };
    },
    sendHttpRequest: (url, options, body) => {
      calls.requests.push({ url, options, body: JSON.parse(body) });
      return fail ? Promise.reject({ reason: 'failed' }) : Promise.resolve({ statusCode: status, body: '{}' });
    },
  };
  const required = new Set();
  const require = (name) => {
    required.add(name);
    if (!(name in apis)) throw new Error(`unmocked API ${name}`);
    return apis[name];
  };
  const fullData = {
    apiKey: 'sk_live_test', profileId: PROFILE, respectConsent: true, otherEvents: false,
    gtmOnSuccess: () => calls.success++, gtmOnFailure: () => calls.failure++, ...data,
  };
  new Function('require', 'data', code)(require, fullData);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { ...calls, required };
}

test('template sections are valid and complete', () => {
  assert.deepEqual(info.containerContexts, ['SERVER']);
  assert.ok(info.categories.length >= 1 && info.categories.length <= 3);
  assert.ok(parameters.find((p) => p.name === 'apiKey'));
  assert.ok(tpl.includes('___TESTS___'));
});

test('every sandbox API that needs a permission has one', async () => {
  const { required } = await run({ eventData: { event_name: 'purchase' } });
  const granted = new Set(permissions.map((p) => p.instance.key.publicId));
  const needs = { getAllEventData: 'read_event_data', getCookieValues: 'get_cookies', sendHttpRequest: 'send_http', logToConsole: 'logging' };
  for (const api of required) if (needs[api]) assert.ok(granted.has(needs[api]), `${api} needs ${needs[api]}`);
  const urls = permissions.find((p) => p.instance.key.publicId === 'send_http').instance.param.find((p) => p.key === 'urls').value.listItem.map((i) => i.string);
  assert.deepEqual(urls, ['https://zernio.com/api/v1/events']);
});

test('a GA4 purchase becomes a Purchase with the order id, identifiers, click ids and items', async () => {
  const { requests, success } = await run({
    eventData: {
      event_name: 'purchase', transaction_id: 'T-1042', value: '80.5', currency: 'eur', client_id: '123.456', user_id: 'u_9',
      page_location: 'https://shop.example.com/thanks?gclid=Cj0K&fbclid=IwAR1&utm_source=meta', ip_override: '203.0.113.7', user_agent: 'Mozilla/5.0',
      user_data: { email_address: ' Ana@Example.com ', phone_number: '+34600000000', address: { first_name: 'Ana', last_name: 'Ruiz', city: 'Madrid', region: 'MD', postal_code: '28001', country: 'ES' } },
      items: [{ item_id: 'sku_1', item_name: 'Mug', price: 40, quantity: 2, item_category: 'home' }, 'junk'],
      'x-ga-gcd': '13t3t3t3t5l1',
    },
    cookies: { _fbp: 'fb.1.1.2', _zid: 'zid_abc', _ttp: 'ttp_1' },
  });
  assert.equal(success, 1);
  assert.equal(requests.length, 1);
  const { url, options, body } = requests[0];
  assert.equal(url, 'https://zernio.com/api/v1/events');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers.Authorization, 'Bearer sk_live_test');
  assert.equal(body.profileId, PROFILE);
  assert.equal(body.mode, 'async');
  assert.equal(body.source, 'sgtm');
  assert.equal(options.headers['User-Agent'], 'Zernio-sGTM-Template/1.0');
  const [event] = body.events;
  assert.deepEqual(event, {
    eventName: 'Purchase',
    eventTime: 1790000000,
    eventId: 'T-1042',
    actionSource: 'web',
    value: 80.5,
    currency: 'EUR',
    sourceUrl: 'https://shop.example.com/thanks?gclid=Cj0K&fbclid=IwAR1&utm_source=meta',
    items: [{ id: 'sku_1', name: 'Mug', category: 'home', price: 40, quantity: 2 }],
    consent: { adStorage: 'GRANTED', analyticsStorage: 'GRANTED', adUserData: 'GRANTED', adPersonalization: 'GRANTED' },
    user: {
      email: 'Ana@Example.com', phone: '+34600000000', firstName: 'Ana', lastName: 'Ruiz', city: 'Madrid', state: 'MD', zip: '28001', country: 'ES',
      externalId: 'u_9', ipAddress: '203.0.113.7', userAgent: 'Mozilla/5.0', gaClientId: '123.456', visitorId: 'zid_abc', orderId: 'T-1042',
      clickIds: { gclid: 'Cj0K', fbp: 'fb.1.1.2', ttp: 'ttp_1', fbc: `fb.1.${NOW}.IwAR1` },
    },
  });
});

test('the _fbc cookie wins over building one from fbclid', async () => {
  const { requests } = await run({ eventData: { event_name: 'generate_lead', page_location: 'https://a.example/?fbclid=X' }, cookies: { _fbc: 'fb.1.5.Y' } });
  assert.equal(requests[0].body.events[0].user.clickIds.fbc, 'fb.1.5.Y');
  assert.equal(requests[0].body.events[0].eventName, 'Lead');
});

test('non-purchase events use the GA4 event_id when set, else a generated id', async () => {
  const withId = await run({ eventData: { event_name: 'sign_up', event_id: 'evt_7', transaction_id: 'T-1' } });
  assert.equal(withId.requests[0].body.events[0].eventId, 'evt_7');
  const without = await run({ eventData: { event_name: 'add_to_cart', client_id: 'c1' } });
  assert.equal(without.requests[0].body.events[0].eventId, `c1.AddToCart.${NOW}.42`);
});

test('page views and other unnamed events are skipped unless asked for', async () => {
  const skipped = await run({ eventData: { event_name: 'page_view' } });
  assert.equal(skipped.requests.length, 0);
  assert.equal(skipped.success, 1);
  const sent = await run({ eventData: { event_name: 'booked_demo' }, data: { otherEvents: true } });
  assert.equal(sent.requests[0].body.events[0].eventName, 'booked_demo');
});

test('an event name override applies to every event', async () => {
  const { requests } = await run({ eventData: { event_name: 'page_view' }, data: { eventName: 'Schedule' } });
  assert.equal(requests[0].body.events[0].eventName, 'Schedule');
});

test('denied ad consent skips the event by default and is forwarded when the check is off', async () => {
  const denied = { event_name: 'generate_lead', 'x-ga-gcd': '13t3t3q3q5l1' };
  const skipped = await run({ eventData: denied });
  assert.equal(skipped.requests.length, 0);
  assert.equal(skipped.success, 1);
  const sent = await run({ eventData: denied, data: { respectConsent: false } });
  assert.deepEqual(sent.requests[0].body.events[0].consent, { adStorage: 'GRANTED', analyticsStorage: 'GRANTED', adUserData: 'DENIED', adPersonalization: 'DENIED' });
});

test('gcs alone gives ad_storage and analytics_storage', async () => {
  const skipped = await run({ eventData: { event_name: 'purchase', 'x-ga-gcs': 'G101' } });
  assert.equal(skipped.requests.length, 0);
  const sent = await run({ eventData: { event_name: 'purchase', 'x-ga-gcs': 'G110' } });
  assert.deepEqual(sent.requests[0].body.events[0].consent, { adStorage: 'GRANTED', analyticsStorage: 'DENIED' });
});

test('no consent signals sends no consent object, and not-set letters are left out', async () => {
  const none = await run({ eventData: { event_name: 'purchase' } });
  assert.equal(none.requests[0].body.events[0].consent, undefined);
  const partial = await run({ eventData: { event_name: 'purchase', 'x-ga-gcd': '11l1l1l1l5l1' } });
  assert.equal(partial.requests[0].body.events[0].consent, undefined);
});

test('the country field overrides the address country and test code is passed', async () => {
  const { requests } = await run({ eventData: { event_name: 'purchase', user_data: { address: { country: 'US' } } }, data: { country: 'DE', testCode: 'TEST123' } });
  assert.equal(requests[0].body.events[0].user.country, 'DE');
  assert.equal(requests[0].body.testCode, 'TEST123');
});

test('a refusal or a network failure fails the tag', async () => {
  assert.equal((await run({ eventData: { event_name: 'purchase' }, status: 401 })).failure, 1);
  assert.equal((await run({ eventData: { event_name: 'purchase' }, fail: true })).failure, 1);
});

test('debug logging only when asked', async () => {
  assert.equal((await run({ eventData: { event_name: 'purchase' } })).logs.length, 0);
  assert.ok((await run({ eventData: { event_name: 'purchase' }, data: { debug: true } })).logs.length > 0);
});

test('a refund keeps its own id so it never replaces the stored purchase', async () => {
  const { requests } = await run({ eventData: { event_name: 'refund', transaction_id: 'T-1', event_id: 'r_1' } });
  assert.equal(requests[0].body.events[0].eventName, 'Refund');
  assert.equal(requests[0].body.events[0].eventId, 'r_1');
});

test('values the API would refuse are left out instead of failing the event', async () => {
  const { requests } = await run({ eventData: { event_name: 'purchase', value: '80,50', currency: 'euro', items: [{ item_id: 'a', price: 'x', quantity: '2' }], page_location: 'not a url' } });
  const [event] = requests[0].body.events;
  assert.equal('value' in event, false);
  assert.equal('currency' in event, false);
  assert.deepEqual(event.items, [{ id: 'a', quantity: 2 }]);
  assert.equal(event.sourceUrl, 'not a url');
});

test('Elevar-style dl_ names and Meta-style names map to standard names', async () => {
  assert.equal((await run({ eventData: { event_name: 'dl_purchase' } })).requests[0].body.events[0].eventName, 'Purchase');
  assert.equal((await run({ eventData: { event_name: 'Lead' } })).requests[0].body.events[0].eventName, 'Lead');
});

test('hashed email and phone go as emailSha256 and phoneSha256, lower-cased, and a plain value wins', async () => {
  const digest = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';
  const phoneDigest = '32f67ab4e4312618b09cd23ed8ce41b13e095fe52b73b2e8da8ef49830e50dba';
  let { requests } = await run({ eventData: { event_name: 'generate_lead', event_id: 'e1', user_data: { sha256_email_address: digest.toUpperCase(), sha256_phone_number: phoneDigest } } });
  assert.deepEqual(requests[0].body.events[0].user, { emailSha256: digest, phoneSha256: phoneDigest });
  ({ requests } = await run({ eventData: { event_name: 'generate_lead', event_id: 'e2', user_data: { email_address: digest, phone_number: '+34600000000', sha256_phone_number: phoneDigest } } }));
  assert.deepEqual(requests[0].body.events[0].user, { emailSha256: digest, phone: '+34600000000' });
  ({ requests } = await run({ eventData: { event_name: 'generate_lead', event_id: 'e3', user_data: { email_address: 'ana@example.com', sha256_email_address: digest, sha256_phone_number: 'not-a-digest' } } }));
  assert.deepEqual(requests[0].body.events[0].user, { email: 'ana@example.com' });
});
