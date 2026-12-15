import type { Metadata } from "next";
import { LICENCE_URL } from "../../components/wiktionary-credit";

export const metadata: Metadata = {
  title: "Credits & licences",
  description: "The sources this site uses and their licences.",
};

const IPA_DICT_LICENCE = `The MIT License (MIT)

Copyright (c) 2016 dohliam

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const a = "font-medium text-accent underline underline-offset-2";
const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

/**
 * Every outside source the site uses, with its licence and the credit it asks for (ADR 0017). Our lessons, their
 * vocabulary sheets, questions, voice-overs and this site's design and code are our own.
 */
export default function Credits() {
  const section = "flex flex-col gap-2";
  const h2 = "text-2xl font-extrabold tracking-tight";
  return (
    <article className="flex max-w-3xl flex-col gap-8 font-sans">
      <header className="flex flex-col gap-2">
        <h1 className="text-4xl font-extrabold tracking-tight tracking-tight">Credits &amp; licences</h1>
        <p className="text-muted">
          Our lessons, their vocabulary, questions and recordings, and this site&apos;s design and code are our own.
          These are the outside sources we use, and the licences they come with.
        </p>
      </header>

      <section className={section} aria-labelledby="wiktionary">
        <h2 id="wiktionary" className={h2}>
          Dictionary: Wiktionary
        </h2>
        <p>
          The meanings, pronunciations (IPA) and many of the translations in the Quick dictionary and the Dictionary
          come from{" "}
          <a href="https://en.wiktionary.org/" className={a} {...ext}>
            Wiktionary
          </a>
          , written by its contributors, and are used under the{" "}
          <a href={LICENCE_URL} className={a} rel="noopener noreferrer license" target="_blank">
            Creative Commons Attribution-ShareAlike 4.0 licence (CC BY-SA 4.0)
          </a>
          . We use the English extract made by{" "}
          <a href="https://kaikki.org/" className={a} {...ext}>
            Wiktextract (kaikki.org)
          </a>
          .
        </p>
        <p>
          <strong>What we changed:</strong> for each word we keep its most common meaning, shortened, and that
          meaning&apos;s translations; our editors sometimes correct an entry. Each word links to its Wiktionary entry,
          where its full history and authors are.
        </p>
        <p>
          <strong>Your rights:</strong> our adapted dictionary entries are shared under the same licence, CC BY-SA 4.0:
          you may reuse them, giving the same credit and the same freedom.
        </p>
        <p className="text-sm text-muted">
          Wiktionary is a trademark of the Wikimedia Foundation. This site isn&apos;t made or endorsed by Wiktionary or
          the Wikimedia Foundation.
        </p>
      </section>

      <section className={section} aria-labelledby="word-lists">
        <h2 id="word-lists" className={h2}>
          Common words: NGSL and NAWL
        </h2>
        <p>
          The common words in our dictionary, their order and the short meanings some word details start from, come from
          the{" "}
          <a href="https://www.newgeneralservicelist.com/" className={a} {...ext}>
            New General Service List 1.2 and New Academic Word List 1.2
          </a>{" "}
          by Charles Browne, Brent Culligan and Joseph Phillips, used under the{" "}
          <a href={LICENCE_URL} className={a} rel="noopener noreferrer license" target="_blank">
            CC BY-SA 4.0 licence
          </a>
          .
        </p>
        <p>
          <strong>What we changed:</strong> we keep each word&apos;s rank and short meaning, fix a few broken meanings,
          and use them to order and guide the meanings, word families and synonyms our AI writes.
        </p>
      </section>

      <section className={section} aria-labelledby="ipa-dict">
        <h2 id="ipa-dict" className={h2}>
          Pronunciation gaps: ipa-dict
        </h2>
        <p>
          A few pronunciations Wiktionary lacks come from{" "}
          <a href="https://github.com/open-dict-data/ipa-dict" className={a} {...ext}>
            ipa-dict
          </a>
          , under this licence:
        </p>
        <pre className="overflow-x-auto rounded-xl bg-surface p-4 text-xs leading-relaxed whitespace-pre-wrap text-muted">
          {IPA_DICT_LICENCE}
        </pre>
      </section>

      <section className={section} aria-labelledby="ours">
        <h2 id="ours" className={h2}>
          Translations and sounds
        </h2>
        <p>
          Translations marked “machine translation” were drafted by our own AI. Words, phrases and lessons are voiced
          for us with ElevenLabs.
        </p>
      </section>

      <section className={section} aria-labelledby="fonts">
        <h2 id="fonts" className={h2}>
          Fonts
        </h2>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>
            This site: Nunito, Patrick Hand and Literata, under the{" "}
            <a href="https://openfontlicense.org/" className={a} {...ext}>
              SIL Open Font License 1.1
            </a>
            .
          </li>
          <li>
            Downloads (PDF): Noto Serif (© The Noto Project Authors), under the SIL Open Font License 1.1, and DejaVu
            Sans for a few symbols (Bitstream Vera licence; DejaVu changes are in the public domain).
          </li>
        </ul>
      </section>
    </article>
  );
}
