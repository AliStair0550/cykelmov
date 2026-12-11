// Sporing med samtykke: GA4 (statistik) og Meta Pixel (marketing).
//
// Intet tredjeparts-script indlæses, før brugeren har sagt ja til den
// pågældende kategori i cookie-banneret. Siger brugeren nej, sendes intet.
// Alle hændelser går gennem spor(), som sender til GA4 og Meta samme sted.
//
// ID'erne kan overstyres med miljøvariabler (PUBLIC_GA4_ID,
// PUBLIC_META_PIXEL_ID). Ellers bruges standardværdierne herunder.

export const GA4_ID = (import.meta.env.PUBLIC_GA4_ID as string) || 'G-NYT1TE3QL0';
export const META_PIXEL_ID =
  (import.meta.env.PUBLIC_META_PIXEL_ID as string) || '1778952603179029';

// ---------- Samtykke ----------

export interface Samtykke {
  v: number;
  statistik: boolean;
  marketing: boolean;
  /** Tidspunkt for valget (ms). Vi spørger igen efter 12 måneder. */
  tid: number;
}

const NOEGLE = 'cykelmov-samtykke';
// Hæv versionen, hvis kategorier eller leverandører ændres væsentligt,
// så alle bliver spurgt igen.
const VERSION = 1;
const MAKS_ALDER_MS = 365 * 24 * 60 * 60 * 1000;
export const SAMTYKKE_EVENT = 'cykelmov:samtykke';

export function hentSamtykke(): Samtykke | null {
  try {
    const raa = localStorage.getItem(NOEGLE);
    if (!raa) return null;
    const s = JSON.parse(raa) as Samtykke;
    if (s.v !== VERSION || typeof s.tid !== 'number') return null;
    if (Date.now() - s.tid > MAKS_ALDER_MS) return null;
    return { v: s.v, statistik: !!s.statistik, marketing: !!s.marketing, tid: s.tid };
  } catch {
    return null;
  }
}

/** Gemmer brugerens valg og starter/stopper sporing derefter. */
export function gemSamtykke(statistik: boolean, marketing: boolean): void {
  const foer = hentSamtykke();
  const ny: Samtykke = { v: VERSION, statistik, marketing, tid: Date.now() };
  try {
    localStorage.setItem(NOEGLE, JSON.stringify(ny));
  } catch {
    /* privat tilstand o.l.: valget gælder så kun denne sidevisning */
  }
  window.dispatchEvent(new CustomEvent(SAMTYKKE_EVENT, { detail: ny }));

  // Trukket samtykke tilbage: slet cookies og genindlæs, så scripts forsvinder.
  const traekStat = (foer?.statistik || gaAktiv) && !statistik;
  const traekMarketing = (foer?.marketing || metaAktiv) && !marketing;
  if (traekStat || traekMarketing) {
    // Stop Google i at skrive nye cookies, før vi sletter de gamle.
    w.gtag?.('consent', 'update', {
      analytics_storage: statistik ? 'granted' : 'denied',
      ...annonceSamtykke(marketing),
    });
  }
  ryddCookies({ statistik, marketing });
  if (traekStat || traekMarketing) {
    window.location.reload();
    return;
  }
  aktiver(ny);
}

const GA_COOKIES = /^(_ga|_ga_.*|_gid|_gat.*)$/;
const ANNONCE_COOKIES = /^(_fbp|_fbc|_gcl_.*)$/;

/** Fjerner cookies fra kategorier, der ikke (længere) er samtykke til. */
function ryddCookies(s: { statistik: boolean; marketing: boolean } | null) {
  if (!s?.statistik) sletCookies(GA_COOKIES);
  if (!s?.marketing) sletCookies(ANNONCE_COOKIES);
}

function sletCookies(moenster: RegExp) {
  const vaert = location.hostname;
  const domaener = ['', vaert, '.' + vaert, '.' + vaert.split('.').slice(-2).join('.')];
  document.cookie.split(';').forEach((c) => {
    const navn = c.split('=')[0].trim();
    if (!moenster.test(navn)) return;
    domaener.forEach((d) => {
      document.cookie =
        `${navn}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/` + (d ? `; domain=${d}` : '');
    });
  });
}

// ---------- Indlæsning af tredjeparts-scripts ----------

type Fn = (...args: unknown[]) => void;
type W = Window & {
  dataLayer?: unknown[];
  gtag?: Fn;
  fbq?: Fn & Record<string, unknown>;
  _fbq?: unknown;
};
const w = window as W;

let gaAktiv = false;
let metaAktiv = false;
// Sidst sporede side pr. kanal, så intet sendes to gange for samme side.
let gaSide: string | null = null;
let metaSide: string | null = null;
let gaProdukt: string | null = null;
let metaProdukt: string | null = null;

function indsaetScript(src: string) {
  const s = document.createElement('script');
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

function annonceSamtykke(marketing: boolean) {
  const v = marketing ? 'granted' : 'denied';
  return { ad_storage: v, ad_user_data: v, ad_personalization: v };
}

function startGA(marketing: boolean) {
  if (gaAktiv) {
    w.gtag?.('consent', 'update', annonceSamtykke(marketing));
    return;
  }
  gaAktiv = true;
  w.dataLayer = w.dataLayer || [];
  // Googles standard-stub: kald lægges i dataLayer, indtil gtag.js er hentet.
  w.gtag = function () {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer!.push(arguments);
  };
  // Consent Mode: statistik er givet; Google Ads-cookies (_gcl_au) kun med marketing.
  w.gtag('consent', 'default', { analytics_storage: 'granted', ...annonceSamtykke(marketing) });
  w.gtag('js', new Date());
  // config sender selv page_view for den aktuelle side.
  w.gtag('config', GA4_ID, { transport_type: 'beacon' });
  gaSide = sideNoegle();
  indsaetScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA4_ID)}`);
}

function startMeta() {
  if (metaAktiv) return;
  metaAktiv = true;
  // Metas officielle base-kode (fbq-stub), skrevet ud som TypeScript.
  if (!w.fbq) {
    const n = function () {
      // eslint-disable-next-line prefer-rest-params
      const args = arguments;
      const self = n as unknown as { callMethod?: Fn; queue: unknown[] };
      if (self.callMethod) self.callMethod.apply(n, args as unknown as unknown[]);
      else self.queue.push(args);
    } as unknown as Fn & Record<string, unknown>;
    w.fbq = n;
    if (!w._fbq) w._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = '2.0';
    n.queue = [];
    indsaetScript('https://connect.facebook.net/en_US/fbevents.js');
  }
  // Slå Metas automatiske hændelser fra (klik på knapper, sidedata), så kun
  // de hændelser, vi selv sender via spor(), går til Meta.
  w.fbq('set', 'autoConfig', false, META_PIXEL_ID);
  w.fbq('init', META_PIXEL_ID);
}

function sideNoegle() {
  return location.pathname + location.search;
}

/** Sender sidevisning til de kanaler, der er givet samtykke til. */
function sideVisning() {
  const side = sideNoegle();
  if (gaAktiv && gaSide !== side) {
    w.gtag?.('event', 'page_view', { page_location: location.href, page_title: document.title });
    gaSide = side;
  }
  if (metaAktiv && metaSide !== side) {
    w.fbq?.('track', 'PageView');
    metaSide = side;
  }
}

/** Sidespecifikke hændelser, fx visning af en cykelside (data-spor-produkt). */
function sideHaendelser() {
  const el = document.querySelector<HTMLElement>('[data-spor-produkt]');
  if (!el) return;
  const side = sideNoegle();
  const data: SporData = {
    id: el.dataset.id,
    navn: el.dataset.navn,
    kategori: el.dataset.kategori,
    value: Number(el.dataset.pris || 0),
    currency: 'DKK',
  };
  spor('vis_cykel', data, { ga: gaProdukt !== side, meta: metaProdukt !== side });
  if (gaAktiv) gaProdukt = side;
  if (metaAktiv) metaProdukt = side;
}

function aktiver(s: Samtykke) {
  if (s.statistik) startGA(s.marketing);
  if (s.marketing) startMeta();
  sideVisning();
  sideHaendelser();
}

// ---------- Fælles hændelser ----------

export type Haendelse = 'klik_ring' | 'booking_vaerksted' | 'reservation_cykel' | 'vis_cykel';

export interface SporData {
  value?: number;
  currency?: string;
  /** Sanity _id (bruges som content_ids / item_id). */
  id?: string;
  navn?: string;
  kategori?: string;
}

const META_NAVN: Record<Haendelse, string> = {
  klik_ring: 'Contact',
  booking_vaerksted: 'Schedule',
  reservation_cykel: 'Lead',
  vis_cykel: 'ViewContent',
};

/**
 * Sender én hændelse til GA4 og Meta (kun de kanaler, der er samtykke til).
 * Løftet opfyldes, når hændelsen er afsendt (højst 1 sek.), så man trygt
 * kan navigere bagefter.
 */
export function spor(
  navn: Haendelse,
  data: SporData = {},
  kanaler: { ga?: boolean; meta?: boolean } = {},
): Promise<void> {
  const tilGA = gaAktiv && kanaler.ga !== false && !!w.gtag;
  const tilMeta = metaAktiv && kanaler.meta !== false && !!w.fbq;
  if (!tilGA && !tilMeta) return Promise.resolve();

  return new Promise<void>((resolve) => {
    let faerdig = false;
    const slut = () => {
      if (faerdig) return;
      faerdig = true;
      resolve();
    };
    window.setTimeout(slut, 1000);

    const penge =
      data.value !== undefined ? { value: data.value, currency: data.currency || 'DKK' } : {};

    if (tilMeta) {
      const metaParams: Record<string, unknown> =
        navn === 'vis_cykel'
          ? {
              content_ids: data.id ? [data.id] : [],
              content_type: 'product',
              content_name: data.navn,
              ...penge,
            }
          : navn === 'klik_ring'
            ? {}
            : penge;
      w.fbq!('track', META_NAVN[navn], metaParams);
      // Pixel sendes som billed-request; giv den et øjeblik inden navigation.
      if (!tilGA) window.setTimeout(slut, 300);
    }

    if (tilGA) {
      const gaParams: Record<string, unknown> =
        navn === 'vis_cykel'
          ? {
              ...penge,
              items: [
                {
                  item_id: data.id,
                  item_name: data.navn,
                  item_category: data.kategori,
                  price: data.value,
                },
              ],
            }
          : { ...penge };
      w.gtag!('event', navn === 'vis_cykel' ? 'view_item' : navn, {
        ...gaParams,
        event_callback: slut,
      });
    }
  });
}

// ---------- Start ----------

let startet = false;
export function startSporing() {
  if (startet) return;
  startet = true;
  const s = hentSamtykke();
  // Rester fra et tilbagetrukket eller udløbet samtykke slettes.
  ryddCookies(s);
  if (s) aktiver(s);
  // Klientside-sideskift (hvis Astros ClientRouter tages i brug senere).
  document.addEventListener('astro:page-load', () => {
    const nu = hentSamtykke();
    if (nu) aktiver(nu);
  });
}
