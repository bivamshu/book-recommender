import { useLoad } from "../hooks.ts";

interface Entry {
  word: string;
  phonetic?: string;
  meanings: { partOfSpeech: string; definitions: { definition: string }[] }[];
}

async function define(word: string): Promise<Entry | null> {
  const clean = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "").toLowerCase();
  let response: Response;
  try {
    const address = "https://api.dictionaryapi.dev/api/v2/entries/en/";
    response = await fetch(address + encodeURIComponent(clean));
  } catch {
    throw new Error("The dictionary needs an internet connection.");
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("The dictionary isn't responding.");
  return (await response.json())[0];
}

/** English only: that's what the free dictionary covers. */
export function Definition({ word }: { word: string }) {
  const { data, error } = useLoad(() => define(word), word);
  if (error) return <p className="error">{error}</p>;
  if (data === undefined) return <p>Looking up…</p>;
  if (data === null) return <p>No definition found for “{word}”.</p>;
  return (
    <div className="definition">
      <strong>{data.word}</strong> <span className="muted">{data.phonetic}</span>
      <ul>
        {data.meanings.slice(0, 3).map((meaning, index) => (
          <li key={index}>
            <em>{meaning.partOfSpeech}</em> {meaning.definitions[0]?.definition}
          </li>
        ))}
      </ul>
    </div>
  );
}
