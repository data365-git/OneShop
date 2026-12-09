import { existsSync } from "node:fs";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { Reader, type CityResponse } from "mmdb-lib";

/**
 * IP -> country (and city with GEOIP_EDITION=city). Database: DB-IP Lite
 * (free, CC BY 4.0, https://db-ip.com), downloaded once a month and kept on
 * the server - staff IPs never go to a third-party service. Country edition
 * by default (~8 MB RAM); the city edition needs ~130 MB.
 * If the file can't be downloaded the place is just "unknown".
 */

export interface GeoPlace {
  country: string | null;
  city: string | null;
}

const MAX_AGE_MS = 35 * 24 * 60 * 60 * 1000;

export function isPrivateIp(ip: string): boolean {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) {
    const [a = 0, b = 0] = v4.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      a === 0
    );
  }
  const lower = ip.toLowerCase();
  return lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80");
}

function downloadUrls(edition: string, now: Date): string[] {
  return [0, 1].map((back) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    return `https://download.db-ip.com/free/dbip-${edition}-lite-${month}.mmdb.gz`;
  });
}

class Geo {
  private reader: Reader<CityResponse> | null = null;
  private loadedAt = 0;
  private pending: Promise<void> | null = null;
  private readonly edition = process.env.GEOIP_EDITION === "city" ? "city" : "country";
  private readonly dir = process.env.GEOIP_DIR?.trim() || join(tmpdir(), "oneshop-geoip");
  private readonly file = join(this.dir, `dbip-${this.edition}-lite.mmdb`);

  ready() {
    return this.reader !== null;
  }

  lookup(ip: string | null | undefined): GeoPlace | null {
    if (!ip || isPrivateIp(ip)) return null;
    if (!this.reader) {
      void this.ensure();
      return null;
    }
    try {
      const row = this.reader.get(ip.startsWith("::ffff:") ? ip.slice(7) : ip);
      if (!row) return null;
      const country = row.country?.iso_code ?? row.registered_country?.iso_code ?? null;
      const city = row.city?.names?.en ?? null;
      return country || city ? { country, city } : null;
    } catch {
      return null;
    }
  }

  ensure(): Promise<void> {
    this.pending ??= this.refresh()
      .catch((e) => console.error("GeoIP bazasi ochilmadi", e))
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  private async refresh() {
    const age = existsSync(this.file) ? Date.now() - (await stat(this.file)).mtime.getTime() : null;
    if (age === null || age > MAX_AGE_MS) {
      for (const url of downloadUrls(this.edition, new Date())) {
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
          if (!res.ok) continue;
          const raw = gunzipSync(Buffer.from(await res.arrayBuffer()));
          new Reader<CityResponse>(raw); // validate before replacing a good file
          await mkdir(this.dir, { recursive: true });
          await writeFile(`${this.file}.tmp`, raw);
          await rename(`${this.file}.tmp`, this.file);
          console.log(`GeoIP bazasi yangilandi: ${url}`);
          break;
        } catch (e) {
          console.error(`GeoIP bazasini yuklab bo'lmadi: ${url}`, e);
        }
      }
    }
    if (!existsSync(this.file)) return;
    const info = await stat(this.file);
    if (this.reader && info.mtime.getTime() <= this.loadedAt) return;
    this.reader = new Reader<CityResponse>(await readFile(this.file));
    this.loadedAt = info.mtime.getTime();
  }
}

const g = globalThis as unknown as { oneshopGeo?: Geo };
export const geo: Geo = (g.oneshopGeo ??= new Geo());
