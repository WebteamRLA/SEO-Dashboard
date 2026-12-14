import { VISIT_SOURCE_KEY } from "./visit-source";

/**
 * The website's side of visit-source tracking, shown on Settings › Website
 * forms to be added with the Code Snippets plugin. Pure, so it is unit-tested.
 *
 * 1. In every page's head, VISIT_SOURCE_SCRIPT records how the visitor arrived
 *    (utm tags, the website that linked, an ad click id, the landing page) in a
 *    first-party cookie for 90 days: their first visit, and the latest visit
 *    that came from somewhere. A visit with no source (a typed address, a
 *    bookmark, a page on the same site) changes nothing.
 * 2. Fluent Forms sends webhooks in the background by default, after the
 *    visitor has gone; the snippet makes it send them during the submission,
 *    as Elementor does, so the visitor's cookie is there to read.
 *    Safari keeps a script's cookie for 7 days at most, so the server sends it
 *    again, at most once a day per visitor, which it keeps for the full 90.
 * 3. Every request WordPress sends to this dashboard's /api/ during a visitor's
 *    form submission gets the cookie added to its body, under
 *    VISIT_SOURCE_KEY. No form needs a new field. A resend from wp-admin or a
 *    scheduled job is left alone: the cookie there is the admin's, not the visitor's.
 *
 * The cookie holds no personal details: only where the visit came from.
 */

/** Kept short so two visits stay well inside a browser's 4 KB cookie limit. */
const MAX_VALUE = 120;
/** The longest cookie value the script writes; a browser silently refuses one over ~4 KB. */
const MAX_ENCODED = 3500;

/** Runs in the visitor's browser. ES5, so it works in every browser the site supports. */
export const VISIT_SOURCE_SCRIPT = `(function () {
  try {
    var name = "${VISIT_SOURCE_KEY}";
    var params = new URLSearchParams(window.location.search);
    var get = function (key) { return (params.get(key) || "").slice(0, ${MAX_VALUE}); };
    var click = get("gclid") || get("gbraid") || get("wbraid") ? "google"
      : get("msclkid") ? "microsoft"
      : get("fbclid") ? "facebook"
      : get("li_fat_id") ? "linkedin"
      : get("ttclid") ? "tiktok" : "";
    var ref = "";
    if (document.referrer) {
      var from = new URL(document.referrer).hostname.replace(/^www\\./, "");
      var own = window.location.hostname.replace(/^www\\./, "");
      var sameSite = from === own || from.slice(-own.length - 1) === "." + own || own.slice(-from.length - 1) === "." + from;
      if (from && !sameSite) ref = from.slice(0, ${MAX_VALUE});
    }
    var visit = {
      src: get("utm_source"), med: get("utm_medium"), cmp: get("utm_campaign"),
      ref: ref, click: click, page: window.location.pathname.slice(0, ${MAX_VALUE}), at: new Date().toISOString()
    };
    var saved = null;
    var match = document.cookie.match(/(?:^|;\\s*)${VISIT_SOURCE_KEY}=([^;]*)/);
    if (match) { try { saved = JSON.parse(decodeURIComponent(match[1])); } catch (e) { saved = null; } }
    var known = saved && saved.v === 1 && saved.first && saved.last;
    var fromSomewhere = visit.src || visit.med || visit.cmp || visit.ref || visit.click;
    if (known && !fromSomewhere) return;
    var value = { v: 1, first: known ? saved.first : visit, last: visit };
    var encoded = encodeURIComponent(JSON.stringify(value));
    if (encoded.length > ${MAX_ENCODED}) {
      // Unusual tags (long or non-Latin): drop the campaigns and shorten the rest, keeping where the visits came from.
      var cut = function (v) {
        return { src: v.src.slice(0, 30), med: v.med.slice(0, 30), cmp: "", ref: v.ref.slice(0, 60), click: v.click, page: v.page.slice(0, 60), at: v.at };
      };
      try { value = { v: 1, first: cut(value.first), last: cut(value.last) }; } catch (e) { return; }
      encoded = encodeURIComponent(JSON.stringify(value));
      if (encoded.length > ${MAX_ENCODED}) return;
    }
    document.cookie = name + "=" + encoded + "; path=/; max-age=" + 90 * 86400 +
      "; SameSite=Lax" + (window.location.protocol === "https:" ? "; Secure" : "");
  } catch (e) {}
})();`;

/** The Code Snippets snippet (or must-use plugin) for the website, for this dashboard's address. */
export function visitSourcePlugin(dashboardAddress: string): string {
  const host = new URL(dashboardAddress).hostname;
  return `/**
 * RLA dashboard: where each visitor came from.
 * Remembers how a visitor reached the site, and sends it with every form entry
 * that goes to the dashboard (${host}).
 */
add_action( 'wp_head', function () {
    echo <<<'RLA_VISIT_SOURCE'
<script>
${VISIT_SOURCE_SCRIPT}
</script>

RLA_VISIT_SOURCE;
}, 1 );

// Safari keeps a cookie set by a script for 7 days at most. Sent again from the
// server (at most once a day per visitor), it lasts the full 90 days.
add_action( 'template_redirect', function () {
    if ( empty( $_COOKIE['${VISIT_SOURCE_KEY}'] ) || ! empty( $_COOKIE['${VISIT_SOURCE_KEY}_kept'] ) || headers_sent() ) {
        return;
    }
    $visit = substr( wp_unslash( $_COOKIE['${VISIT_SOURCE_KEY}'] ), 0, 4000 );
    $options = array( 'path' => '/', 'secure' => is_ssl(), 'httponly' => false, 'samesite' => 'Lax' );
    // Raw, as the script encodes it: setcookie() would turn spaces into "+".
    setrawcookie( '${VISIT_SOURCE_KEY}', rawurlencode( $visit ), array( 'expires' => time() + 90 * DAY_IN_SECONDS ) + $options );
    setcookie( '${VISIT_SOURCE_KEY}_kept', '1', array( 'expires' => time() + DAY_IN_SECONDS ) + $options );
} );

// Fluent Forms: send webhooks while the visitor is still submitting, so their cookie can go along.
add_filter( 'fluentform/notifying_async_webhook', '__return_false' );

add_filter( 'http_request_args', function ( $args, $url ) {
    if ( empty( $_COOKIE['${VISIT_SOURCE_KEY}'] ) || wp_doing_cron() ) {
        return $args;
    }
    // A resend from wp-admin carries the admin's cookie, not the visitor's.
    $referer = (string) wp_get_raw_referer();
    if ( false !== strpos( $referer, '/wp-admin/' ) || ( is_admin() && ! wp_doing_ajax() ) ) {
        return $args;
    }
    $parts = wp_parse_url( $url );
    if ( ( $parts['host'] ?? '' ) !== '${host}' || 0 !== strpos( $parts['path'] ?? '', '/api/' ) ) {
        return $args;
    }
    $visit = substr( wp_unslash( $_COOKIE['${VISIT_SOURCE_KEY}'] ), 0, 4000 );
    $body  = $args['body'] ?? null;
    if ( is_array( $body ) ) {
        $body['${VISIT_SOURCE_KEY}'] = $visit;
    } elseif ( is_string( $body ) && '' !== $body ) {
        $data = json_decode( $body, true );
        if ( is_array( $data ) ) {
            $data['${VISIT_SOURCE_KEY}'] = $visit;
            $body = wp_json_encode( $data );
        } elseif ( false !== strpos( $body, '=' ) && ! in_array( substr( ltrim( $body ), 0, 1 ), array( '{', '[' ), true ) ) {
            $body .= '&${VISIT_SOURCE_KEY}=' . rawurlencode( $visit );
        }
    }
    $args['body'] = $body;
    return $args;
}, 20, 2 );`;
}
