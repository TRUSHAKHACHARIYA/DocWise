import http from 'http';
import https from 'https';
import dns from 'dns';
import net from 'net';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { cleanText } from '../modules/ingestion/cleaners/text.cleaner';

interface ScrapedContent {
  title: string;
  text: string;
  url: string;
}

/** A problem with the page the user gave us; its message is safe to show. */
export class ScrapeError extends Error {}

const MAX_PAGE_BYTES = 5 * 1024 * 1024;
const PRIVATE_ADDRESS_MESSAGE = 'That address is not a public website.';

// The server fetches URLs that users type in, so it must never be talked into
// reaching private hosts (cloud metadata, the internal network, itself).
const blocked = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(address, prefix, 'ipv4');

// Only global unicast IPv6 (2000::/3) is public; these ranges inside it aren't,
// or can embed a private IPv4 address.
const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]] as const) {
  blocked.addSubnet(address, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) return globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
  return false;
}

// Checked at connection time, on the address actually used, so neither
// redirects nor DNS records that change between lookups can get around it.
const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    if (addresses.length === 0 || addresses.some((a) => !isPublicAddress(a.address))) {
      return callback(new ScrapeError(PRIVATE_ADDRESS_MESSAGE) as NodeJS.ErrnoException, '', 0);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

/** Throws unless the URL is http(s) and, if its host is an IP address, a public one. */
export function assertPublicUrl(raw: string): void {
  const url = new URL(raw);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ScrapeError('Only http:// and https:// addresses are supported.');
  }
  // Connections to an IP address skip DNS, so publicLookup never sees them.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !isPublicAddress(host)) throw new ScrapeError(PRIVATE_ADDRESS_MESSAGE);
}

const httpAgent = new http.Agent({ lookup: publicLookup });
const httpsAgent = new https.Agent({ lookup: publicLookup });

/**
 * Basic web scraper to extract text from a URL.
 */
export async function scrapeUrl(url: string): Promise<ScrapedContent> {
  assertPublicUrl(url);

  let html: string;
  try {
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'DocWise/1.0 (Web Scraping Service)',
      },
      timeout: 10000,
      signal: AbortSignal.timeout(20000),
      responseType: 'text',
      maxContentLength: MAX_PAGE_BYTES,
      maxRedirects: 5,
      beforeRedirect: (options) => assertPublicUrl(options.href),
      httpAgent,
      httpsAgent,
      proxy: false,
    });
    const type = String(response.headers['content-type'] ?? 'text/html').toLowerCase();
    if (!/^(text\/|application\/xhtml)/.test(type)) {
      throw new ScrapeError('That link is a file, not a web page. Download it and upload the file instead.');
    }
    html = String(response.data);
  } catch (error: any) {
    // axios wraps errors thrown while connecting or redirecting.
    for (let e = error; e; e = e.cause) if (e instanceof ScrapeError) throw e;
    console.error(`Scraping failed for ${url}:`, error.message);
    if (error.response?.status) throw new ScrapeError(`The website refused the request (HTTP ${error.response.status}).`);
    if (/maxContentLength/.test(error.message)) throw new ScrapeError('That page is too large to import.');
    if (error.message === PRIVATE_ADDRESS_MESSAGE) throw new ScrapeError(PRIVATE_ADDRESS_MESSAGE);
    throw new ScrapeError('Could not reach that website. Check the address and try again.');
  }

  const $ = cheerio.load(html);
  const title = cleanText($('title').first().text()).replace(/\s+/g, ' ').slice(0, 200) || url.slice(0, 200);

  // Remove script and style elements
  $('script, style, noscript, iframe, nav, footer, header').remove();

  // Attempt to get main content, fall back to body
  let content = $('main').text();
  if (!content || content.trim().length < 200) {
    content = $('article').text();
  }
  if (!content || content.trim().length < 200) {
    content = $('body').text();
  }

  const text = cleanText(content).replace(/[ \t]{2,}/g, ' ').replace(/\n\s*\n/g, '\n').trim();
  if (!text) throw new ScrapeError('No readable text was found on that page.');

  return { title, text, url };
}
