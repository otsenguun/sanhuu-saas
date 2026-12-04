/**
 * Хайлтын текстийг кирилл / латин (галиг)-аас үл хамааран харьцуулах "түлхүүр" болгоно.
 *
 * "касс орлого", "kass orlogo", "хөрөнгө", "khurungu", "hurungu", "horongo" — бүгд ижил түлхүүртэй болно.
 * Галигаар бичихэд олон хувилбартай үсгүүдийг нэг бүлэгт нэгтгэнэ:
 *   о/ө/у/ү/q → u,  х/kh/x → h,  ц/ts → c,  ж/zh → j,  й/ы/ь → i,  в/w → v,  е/ye → e,
 *   y → ү (гийгүүлэгчийн дараа: gyilgee) эсвэл й (эгшгийн дараа: taylan)
 * мөн давхар үсгийг нэг болгоно (гүйлгээ → guilge, касс → kas).
 * Цөөн (зуу орчим) үйлдлээс хайдаг тул ийм "бүдүүн" нэгтгэл нь буруу таарахаас илүү ашигтай.
 */
const CYRILLIC: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l',
  м: 'm', н: 'n', о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ү: 'u', ф: 'f', х: 'h', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: 'i', э: 'e', ю: 'yu', я: 'ya',
};

export function searchKey(text: string): string {
  let s = text.normalize('NFC').toLowerCase();
  s = s.replace(/[Ѐ-ӿ]/g, (ch) => CYRILLIC[ch] ?? ch);
  s = s
    .replace(/kh/g, 'h')
    .replace(/x/g, 'h')
    .replace(/zh/g, 'j')
    .replace(/ts/g, 'c')
    .replace(/ye/g, 'e')
    .replace(/w/g, 'v')
    .replace(/q/g, 'o')
    // гийгүүлэгчийн дараах y нь ү (gyilgee, yndsen); эгшгийн дараах, эсвэл я/ё/ю-гийн y нь й/и
    .replace(/(^|[^aeiou])y(?![aeou])/g, '$1u')
    .replace(/y/g, 'i')
    .replace(/[ou]/g, 'u');
  return s
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/([a-z])\1+/g, '$1')
    .trim();
}

/** Хайлт хийх талбар: текст ба жин (нэр > түлхүүр үг > байршил) */
export type SearchField = { text: string; weight: number };

export type PreparedField = { words: string[]; joined: string; weight: number };

export function prepareFields(fields: SearchField[]): PreparedField[] {
  return fields
    .map((f) => {
      const key = searchKey(f.text);
      return { words: key ? key.split(' ') : [], joined: key.replace(/ /g, ''), weight: f.weight };
    })
    .filter((f) => f.words.length > 0);
}

/**
 * Асуулгын үг бүр аль нэг талбарт таарах ёстой (AND). Таараагүй бол 0.
 * Оноо: үгийн эхлэлтэй таарвал жин×3, үгийн дотор бол жин×2, хоосон зайгүй нийлүүлсэн текстэд бол жин×1
 * (сүүлийн хоёр нь 2+ үсэгтэй үед л).
 * Нэрийн эхлэл бүх асуулгаар эхэлбэл нэмэлт оноо.
 */
export function scoreFields(query: string, fields: PreparedField[]): number {
  const q = searchKey(query);
  if (!q) return 0;
  let total = 0;
  for (const token of q.split(' ')) {
    let best = 0;
    for (const f of fields) {
      let s = 0;
      if (f.words.some((w) => w.startsWith(token))) s = 3;
      // Нэг үсгээр үгийн дундаас хайвал бараг бүх зүйл таарна — зөвхөн эхлэлээр
      else if (token.length > 1 && f.words.some((w) => w.includes(token))) s = 2;
      else if (token.length > 1 && f.joined.includes(token)) s = 1;
      best = Math.max(best, s * f.weight);
    }
    if (best === 0) return 0;
    total += best;
  }
  const first = fields[0];
  if (first && first.words.join(' ').startsWith(q)) total += 5;
  return total;
}
