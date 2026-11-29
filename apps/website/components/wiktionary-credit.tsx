/**
 * The credit Wiktionary's licence asks for (CC BY-SA 4.0): the source (the word's own entry, by Wiktionary's
 * contributors), the licence, and that the text was changed (shortened, sometimes corrected by our editors). See
 * the Credits & licences page.
 */
export const LICENCE_URL = "https://creativecommons.org/licenses/by-sa/4.0/";
export const entryUrl = (word: string) =>
  `https://en.wiktionary.org/wiki/${encodeURIComponent(word.replace(/ /g, "_"))}`;

const link = "underline underline-offset-2 hover:text-accent";

export function WiktionaryCredit({ word, className = "" }: { word?: string; className?: string }) {
  return (
    <p className={`text-[0.7rem] leading-snug text-muted ${className}`}>
      Adapted from{" "}
      {word ? (
        <>
          the Wiktionary entry{" "}
          <a href={entryUrl(word)} target="_blank" rel="noopener noreferrer" className={link}>
            “{word}”
          </a>
        </>
      ) : (
        <a href="https://en.wiktionary.org/" target="_blank" rel="noopener noreferrer" className={link}>
          Wiktionary
        </a>
      )}{" "}
      by its contributors (shortened, and sometimes corrected by our editors) ·{" "}
      <a href={LICENCE_URL} target="_blank" rel="noopener noreferrer license" className={link}>
        CC BY-SA 4.0
      </a>{" "}
      ·{" "}
      <a href="/credits" className={link}>
        Credits
      </a>
    </p>
  );
}
