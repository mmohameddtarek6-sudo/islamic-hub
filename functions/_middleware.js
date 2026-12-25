// Cloudflare Pages Function: records every request's user agent server-side.
// Deploy as functions/_middleware.js in the site's Pages project.
// Requires an Analytics Engine binding named CRAWL_LOG (dataset: crawler_log).
//
// Why a Function and not the beacon: the existing /hit beacon is JavaScript,
// so a crawler never runs it. Only a request-time hook can see Googlebot.

export async function onRequest(context) {
  const { request, env, next } = context;
  try {
    const ua = request.headers.get('user-agent') || '';
    const cf = request.cf || {};
    env.CRAWL_LOG.writeDataPoint({
      blobs: [
        new URL(request.url).hostname,          // blob1 site
        new URL(request.url).pathname,          // blob2 path
        ua.slice(0, 256),                       // blob3 user agent
        request.headers.get('referer') || '',   // blob4 referrer
        cf.country || '',                       // blob5 country
        cf.asOrganization || ''                 // blob6 ASN org
      ],
      doubles: [1],
      indexes: [new URL(request.url).hostname]
    });
  } catch (e) {
    // never let logging break a page
  }
  return next();
}
