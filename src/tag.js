const generateRandom = require('generateRandom');
const getAllEventData = require('getAllEventData');
const getCookieValues = require('getCookieValues');
const getTimestampMillis = require('getTimestampMillis');
const getType = require('getType');
const JSON = require('JSON');
const logToConsole = require('logToConsole');
const makeNumber = require('makeNumber');
const makeString = require('makeString');
const Math = require('Math');
const Object = require('Object');
const parseUrl = require('parseUrl');
const sendHttpRequest = require('sendHttpRequest');

const ENDPOINT = 'https://zernio.com/api/v1/events';
// Zernio counts events sent through this template by the request's source and user agent.
const SOURCE = 'sgtm';
const USER_AGENT = 'Zernio-sGTM-Template/1.0';

// GA4 event names and the standard names Zernio stores and forwards them under (the Zernio tag's own list).
const STANDARD_NAMES = {
  purchase: 'Purchase',
  dl_purchase: 'Purchase',
  generate_lead: 'Lead',
  lead: 'Lead',
  dl_lead: 'Lead',
  sign_up: 'CompleteRegistration',
  dl_sign_up: 'CompleteRegistration',
  complete_registration: 'CompleteRegistration',
  completeregistration: 'CompleteRegistration',
  subscribe: 'Subscribe',
  dl_subscribe: 'Subscribe',
  start_trial: 'StartTrial',
  starttrial: 'StartTrial',
  submit_application: 'SubmitApplication',
  submitapplication: 'SubmitApplication',
  schedule: 'Schedule',
  contact: 'Contact',
  view_item: 'ViewContent',
  dl_view_item: 'ViewContent',
  viewcontent: 'ViewContent',
  add_to_cart: 'AddToCart',
  dl_add_to_cart: 'AddToCart',
  addtocart: 'AddToCart',
  add_to_wishlist: 'AddToWishlist',
  addtowishlist: 'AddToWishlist',
  begin_checkout: 'InitiateCheckout',
  dl_begin_checkout: 'InitiateCheckout',
  initiatecheckout: 'InitiateCheckout',
  add_payment_info: 'AddPaymentInfo',
  dl_add_payment_info: 'AddPaymentInfo',
  addpaymentinfo: 'AddPaymentInfo',
  add_shipping_info: 'AddShippingInfo',
  dl_add_shipping_info: 'AddShippingInfo',
  search: 'Search',
  view_search_results: 'Search',
  dl_search_results: 'Search',
  view_item_list: 'ViewItemList',
  dl_view_item_list: 'ViewItemList',
  select_item: 'SelectItem',
  dl_select_item: 'SelectItem',
  remove_from_cart: 'RemoveFromCart',
  dl_remove_from_cart: 'RemoveFromCart',
  view_cart: 'ViewCart',
  dl_view_cart: 'ViewCart',
  login: 'Login',
  dl_login: 'Login',
  refund: 'Refund',
};

// Ad click ids Zernio reads from the landing URL, under the names POST /v1/events takes them.
const URL_CLICK_IDS = {
  gclid: 'gclid',
  gbraid: 'gbraid',
  wbraid: 'wbraid',
  dclid: 'dclid',
  ttclid: 'ttclid',
  msclkid: 'msclkid',
  twclid: 'twclid',
  li_fat_id: 'li_fat_id',
  epik: 'epik',
  ScCid: 'sccid',
  rdt_cid: 'rdt_cid',
  irclickid: 'irclickid',
  awc: 'awc',
};

// Browser ids set by the platforms' own pixels, and the Zernio tag's visitor id.
const COOKIE_CLICK_IDS = { _fbc: 'fbc', _fbp: 'fbp', _ttp: 'ttp', _scid: 'scid', _epik: 'epik', _rdt_uuid: 'rdt_uuid' };

const isDebug = data.debug === true;
function log(message, value) {
  if (isDebug) logToConsole('[Zernio] ' + message, value);
}

function present(value) {
  return value !== undefined && value !== null && makeString(value) !== '';
}

function text(value) {
  return present(value) ? makeString(value).trim() : undefined;
}

// A finite number, or undefined: Zernio refuses the whole event over a value that is not one.
function number(value) {
  if (!present(value)) return undefined;
  const n = makeNumber(value);
  return getType(n) === 'number' && n === n && n !== 1 / 0 && n !== -1 / 0 ? n : undefined;
}

// A three-letter ISO currency code in upper case, or undefined.
function currencyCode(value) {
  const code = text(value);
  if (!code || code.length !== 3) return undefined;
  const upper = code.toUpperCase();
  for (let i = 0; i < 3; i++) {
    const c = upper.substring(i, i + 1);
    if (c < 'A' || c > 'Z') return undefined;
  }
  return upper;
}

function firstCookie(name) {
  const values = getCookieValues(name);
  return values && values.length ? values[0] : undefined;
}

// A SHA-256 hex digest, lower-cased, or undefined. Zernio passes a digest on without hashing it again.
function sha256Hex(value) {
  const s = text(value);
  if (!s || s.length !== 64) return undefined;
  const lower = s.toLowerCase();
  for (let i = 0; i < 64; i++) {
    if ('0123456789abcdef'.indexOf(lower.substring(i, i + 1)) < 0) return undefined;
  }
  return lower;
}

// A plain email or phone goes as it is, for Zernio to hash per platform; with only a digest, GA4's sha256_ field
// or a plain field that holds one, the digest goes in emailSha256 or phoneSha256.
function setIdentifier(user, field, plainValue, hashedValue) {
  const plain = text(plainValue);
  if (plain && !sha256Hex(plain)) {
    user[field] = plain;
    return;
  }
  setIf(user, field + 'Sha256', sha256Hex(plain) || sha256Hex(hashedValue));
}

function setIf(target, key, value) {
  if (present(value)) target[key] = value;
}

// Consent Mode letters in GA4's gcd parameter: the state each signal ended in.
const GRANTED_LETTERS = 'tnrv';
const DENIED_LETTERS = 'pqmu';
function gcdSignal(letter) {
  if (!letter) return undefined;
  if (GRANTED_LETTERS.indexOf(letter) >= 0) return 'GRANTED';
  if (DENIED_LETTERS.indexOf(letter) >= 0) return 'DENIED';
  return undefined;
}

// gcd lists ad_storage, analytics_storage, ad_user_data and ad_personalization, in that order, as letters between digits.
// gcs (G1xy) carries only ad_storage and analytics_storage, from before Consent Mode v2.
function readConsent(eventData) {
  const consent = {};
  const gcd = text(eventData['x-ga-gcd']);
  if (gcd) {
    const letters = [];
    for (let i = 0; i < gcd.length; i++) {
      const c = gcd.substring(i, i + 1);
      if (c >= 'a' && c <= 'z') letters.push(c);
    }
    setIf(consent, 'adStorage', gcdSignal(letters[0]));
    setIf(consent, 'analyticsStorage', gcdSignal(letters[1]));
    setIf(consent, 'adUserData', gcdSignal(letters[2]));
    setIf(consent, 'adPersonalization', gcdSignal(letters[3]));
  }
  const gcs = text(eventData['x-ga-gcs']);
  if (gcs && gcs.length === 4 && gcs.substring(0, 2) === 'G1') {
    if (!consent.adStorage) consent.adStorage = gcs.substring(2, 3) === '1' ? 'GRANTED' : 'DENIED';
    if (!consent.analyticsStorage) consent.analyticsStorage = gcs.substring(3, 4) === '1' ? 'GRANTED' : 'DENIED';
  }
  return consent;
}

function eventNameOf(eventData) {
  const override = text(data.eventName);
  if (override) return override;
  const name = text(eventData.event_name);
  if (!name) return undefined;
  const standard = STANDARD_NAMES[name.toLowerCase()];
  if (standard) return standard;
  return data.otherEvents === true ? name : undefined;
}

function itemsOf(eventData) {
  if (getType(eventData.items) !== 'array') return undefined;
  const items = [];
  eventData.items.forEach(function (item) {
    if (getType(item) !== 'object') return;
    const out = {};
    setIf(out, 'id', text(item.item_id));
    setIf(out, 'name', text(item.item_name));
    setIf(out, 'category', text(item.item_category));
    setIf(out, 'price', number(item.price));
    setIf(out, 'quantity', number(item.quantity));
    if (out.id || out.name) items.push(out);
  });
  return items.length ? items : undefined;
}

function clickIdsOf(pageLocation) {
  const clickIds = {};
  const url = pageLocation ? parseUrl(pageLocation) : undefined;
  const params = (url && url.searchParams) || {};
  Object.keys(URL_CLICK_IDS).forEach(function (param) {
    const value = params[param];
    setIf(clickIds, URL_CLICK_IDS[param], getType(value) === 'array' ? value[0] : value);
  });
  Object.keys(COOKIE_CLICK_IDS).forEach(function (cookie) {
    if (!clickIds[COOKIE_CLICK_IDS[cookie]]) setIf(clickIds, COOKIE_CLICK_IDS[cookie], firstCookie(cookie));
  });
  // A Meta ad click with no _fbc cookie yet: build it the way Meta's pixel does.
  if (!clickIds.fbc && present(params.fbclid)) {
    clickIds.fbc = 'fb.1.' + getTimestampMillis() + '.' + makeString(params.fbclid);
  }
  return clickIds;
}

function userOf(eventData, clickIds, orderId) {
  const userData = getType(eventData.user_data) === 'object' ? eventData.user_data : {};
  const address = getType(userData.address) === 'object' ? userData.address : {};
  const user = {};
  setIdentifier(user, 'email', text(userData.email_address) || text(userData.email), userData.sha256_email_address);
  setIdentifier(user, 'phone', text(userData.phone_number), userData.sha256_phone_number);
  setIf(user, 'firstName', text(address.first_name));
  setIf(user, 'lastName', text(address.last_name));
  setIf(user, 'city', text(address.city));
  setIf(user, 'state', text(address.region));
  setIf(user, 'zip', text(address.postal_code));
  setIf(user, 'country', text(data.country) || text(address.country));
  setIf(user, 'externalId', text(eventData.user_id));
  setIf(user, 'ipAddress', text(eventData.ip_override));
  setIf(user, 'userAgent', text(eventData.user_agent));
  setIf(user, 'gaClientId', text(eventData.client_id));
  setIf(user, 'visitorId', firstCookie('_zid'));
  setIf(user, 'orderId', orderId);
  if (Object.keys(clickIds).length) user.clickIds = clickIds;
  return user;
}

function eventIdOf(eventData, eventName) {
  const orderId = text(eventData.transaction_id);
  // An order's id is the event id the Zernio tag and store connections give its Purchase, so every copy dedupes.
  // Only the Purchase: Zernio replaces a stored event that comes again under the same id.
  if (orderId && eventName === 'Purchase') return orderId;
  const own = text(eventData.event_id) || text(eventData['x-fb-event_id']);
  if (own) return own;
  const client = text(eventData.client_id) || 'anonymous';
  return client + '.' + eventName + '.' + getTimestampMillis() + '.' + generateRandom(0, 999999);
}

function buildEvent(eventData, eventName, consent) {
  const pageLocation = text(eventData.page_location);
  const orderId = text(eventData.transaction_id);
  const event = {
    eventName: eventName,
    eventTime: Math.floor(getTimestampMillis() / 1000),
    eventId: eventIdOf(eventData, eventName),
    actionSource: 'web',
    user: userOf(eventData, clickIdsOf(pageLocation), orderId),
  };
  setIf(event, 'value', number(eventData.value));
  setIf(event, 'currency', currencyCode(eventData.currency));
  setIf(event, 'sourceUrl', pageLocation);
  setIf(event, 'items', itemsOf(eventData));
  if (Object.keys(consent).length) event.consent = consent;
  return event;
}

const eventData = getAllEventData();
const eventName = eventNameOf(eventData);
if (!eventName) {
  log('Skipped: not an event Zernio forwards', eventData.event_name);
  data.gtmOnSuccess();
} else {
  const consent = readConsent(eventData);
  const adsDenied = consent.adStorage === 'DENIED' || consent.adUserData === 'DENIED';
  if (data.respectConsent !== false && adsDenied) {
    log('Skipped: the visitor denied ad consent', consent);
    data.gtmOnSuccess();
  } else {
    const body = { profileId: text(data.profileId), events: [buildEvent(eventData, eventName, consent)], mode: 'async', source: SOURCE };
    setIf(body, 'testCode', text(data.testCode));
    log('Sending', body);
    sendHttpRequest(ENDPOINT, {
      method: 'POST',
      timeout: 5000,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + text(data.apiKey), 'User-Agent': USER_AGENT },
    }, JSON.stringify(body)).then(function (response) {
      log('Zernio answered ' + response.statusCode, response.body);
      if (response.statusCode >= 200 && response.statusCode < 300) data.gtmOnSuccess();
      else data.gtmOnFailure();
    }, function (error) {
      log('Request failed', error);
      data.gtmOnFailure();
    });
  }
}
