import { useRef, useState } from "react";

/**
 * A chauffeur sending their own paperwork to the office.
 *
 * A renewed badge used to arrive as a photograph in somebody's messages, and
 * somebody in the office had to notice it, save it and file it. More often
 * nobody did: the office held no document at all for any chauffeur on the
 * books. Here it goes straight onto their record, beside the expiry that
 * decides whether they can be given work.
 *
 * They can send one in and they cannot take one back. Once a document is with
 * the office it is the office's record, and the honest way to correct one is
 * to send the right one over the top of it.
 */

/**
 * The ones that are two pictures, not one.
 *
 * Faz, 31 December: "the driving licence: it should be the front and the back
 * pictures." The half that decides whether somebody may carry a passenger,
 * the categories and the endorsements, is on the back.
 */
const TWO_SIDED = ["DVLA licence"];

const KINDS = [
  "Private hire badge",
  "DVLA licence",
  "Passport",
  "Right to work",
  "DBS check",
  "Insurance",
  "Medical",
  "Other",
];

/**
 * What the request can actually carry.
 *
 * A photograph off a phone is three or four megabytes, base64 adds a third
 * again, and the request body stops well before that. So a picture is redrawn
 * at a size a document is still readable at, which lands under half a
 * megabyte and leaves the limit a long way off.
 */
const MAX_EDGE = 1600;
const MAX_BYTES = 3 * 1024 * 1024;

const shrink = (file: File) =>
  new Promise<{ data: string; mime: string; name: string }>((resolve, reject) => {
    // A PDF is already a document and cannot be redrawn, so it goes as it is
    if (file.type === "application/pdf") {
      const plain = new FileReader();
      plain.onerror = () => reject(new Error("That file could not be read"));
      plain.onload = () =>
        resolve({
          data: String(plain.result).split(",")[1] ?? "",
          mime: "application/pdf",
          name: file.name,
        });
      plain.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("That photograph could not be read"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("That photograph could not be opened"));
      img.onload = () => {
        const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("That photograph could not be prepared"));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const url = canvas.toDataURL("image/jpeg", 0.7);
        resolve({
          data: url.split(",")[1] ?? "",
          mime: "image/jpeg",
          name: file.name.replace(/\.[^.]+$/, "") + ".jpg",
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });

export interface DriverPaperworkProps {
  /** The page's own call into the driver function, so this stays a form. */
  send: (body: Record<string, unknown>) => Promise<unknown>;
  /**
   * Out of the way, but still there.
   *
   * Faz, New Year's Day: "on the drivers app, I don't have anywhere to input
   * my details as a driver or to update my driving licence/passport. Is that
   * because I am admin?" It was not because he is admin. This was taken off
   * the screen altogether whenever a job was in hand, so a chauffeur with
   * work on could not reach his own paperwork at all, and there is nowhere
   * else to reach it from: a chauffeur who is not also an admin has one
   * screen and no tab bar.
   *
   * Nothing should compete with the job in front of him, which was the right
   * instinct and the wrong remedy. Quiet is the remedy: a heading and a
   * button, no explanation, at the bottom where it always was.
   */
  quiet?: boolean;
}

export const DriverPaperwork = ({ send, quiet = false }: DriverPaperworkProps) => {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(KINDS[0]);
  const [other, setOther] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  /* Which side is being photographed. A ref rather than state because it is
     read by the picker's own change event and never drawn on the screen. */
  const side = useRef<"front" | "back">("front");

  const named = kind === "Other" ? other.trim() : kind;

  const chosen = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setDone(null);
    if (!named) {
      setError("Say what the document is first.");
      return;
    }
    setBusy(true);
    try {
      const ready = await shrink(file);
      if (!ready.data) throw new Error("That file came out empty");
      // Base64 is four characters for every three bytes
      if (ready.data.length * 0.75 > MAX_BYTES) {
        throw new Error("That file is too big to send. Photograph it instead of scanning it.");
      }
      const back = side.current === "back";
      await send({
        action: "document_send",
        kind: named,
        // The back carries neither: they belong to the document, and the
        // front is where the office reads them from.
        reference: back ? "" : reference,
        expiresOn: back ? "" : expiresOn,
        fileName: ready.name,
        fileMime: ready.mime,
        file: ready.data,
        side: side.current,
      });
      setDone(`${named}${back ? ", the back of it," : ""} sent to the office.`);
      // A two sided document is left open, because he is about to send the
      // other half and closing the panel under him means starting again.
      if (!TWO_SIDED.includes(named)) {
        setOpen(false);
        setOther("");
        setExpiresOn("");
        setReference("");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not send");
    } finally {
      setBusy(false);
      if (picker.current) picker.current.value = "";
    }
  };

  return (
    <div className="border border-border p-5 space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-champagne text-[10px] tracking-[0.3em] uppercase">My paperwork</p>
        {!open && (
          <button
            type="button"
            onClick={() => {
              setOpen(true);
              setDone(null);
              setError(null);
            }}
            className="text-champagne hover:text-foreground transition-colors text-[10px] tracking-[0.2em] uppercase underline underline-offset-4"
          >
            Send one in
          </button>
        )}
      </div>

      {/* The explanation is for somebody with a minute. While a job is in
          front of them this is a heading and a button and nothing else. */}
      {!open && !done && !quiet && (
        <p className="text-smoke text-xs font-light leading-relaxed">
          Photograph your badge, licence or insurance and it goes straight to the office. A new one
          replaces the one they hold, so a renewal takes your expiry date with it.
        </p>
      )}

      {done && <p className="text-champagne text-xs font-light">{done}</p>}

      {open && (
        <div className="space-y-4">
          <div>
            <label
              htmlFor="paperwork-kind"
              className="block text-smoke text-[10px] tracking-[0.2em] uppercase mb-2"
            >
              What is it
            </label>
            <select
              id="paperwork-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              className="w-full bg-background border border-border px-3 py-3 text-foreground text-sm"
            >
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>

          {kind === "Other" && (
            <input
              value={other}
              onChange={(e) => setOther(e.target.value)}
              placeholder="Name the document"
              className="w-full bg-background border border-border px-3 py-3 text-foreground text-sm"
            />
          )}

          <div>
            <label
              htmlFor="paperwork-expiry"
              className="block text-smoke text-[10px] tracking-[0.2em] uppercase mb-2"
            >
              Expires (if it does)
            </label>
            <input
              id="paperwork-expiry"
              type="date"
              value={expiresOn}
              onChange={(e) => setExpiresOn(e.target.value)}
              className="w-full bg-background border border-border px-3 py-3 text-foreground text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="paperwork-reference"
              className="block text-smoke text-[10px] tracking-[0.2em] uppercase mb-2"
            >
              Number on it (optional)
            </label>
            <input
              id="paperwork-reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              className="w-full bg-background border border-border px-3 py-3 text-foreground text-sm"
            />
          </div>

          {/* No capture attribute. It opens the camera and nothing else, so a
              chauffeur who already holds a photo of their badge, or the PDF
              the council emailed them, had to go and find the paper document
              and photograph it again. Without it the phone offers the camera,
              the photo library and Files, and the camera is still one tap. */}
          <input
            ref={picker}
            type="file"
            accept="image/*,application/pdf"
            className="hidden"
            onChange={(e) => void chosen(e.target.files?.[0])}
          />

          <div className="flex gap-3">
            {TWO_SIDED.includes(named) ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    side.current = "front";
                    picker.current?.click();
                  }}
                  className="flex-1 border border-champagne text-champagne hover:bg-champagne hover:text-background transition-colors py-3 text-[10px] tracking-[0.2em] uppercase disabled:opacity-50"
                >
                  {busy ? "Sending" : "The front"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    side.current = "back";
                    picker.current?.click();
                  }}
                  className="flex-1 border border-champagne text-champagne hover:bg-champagne hover:text-background transition-colors py-3 text-[10px] tracking-[0.2em] uppercase disabled:opacity-50"
                >
                  {busy ? "Sending" : "The back"}
                </button>
              </>
            ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                side.current = "front";
                picker.current?.click();
              }}
              className="flex-1 border border-champagne text-champagne hover:bg-champagne hover:text-background transition-colors py-3 text-[10px] tracking-[0.2em] uppercase disabled:opacity-50"
            >
              {busy ? "Sending" : "Photograph it"}
            </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
              className="px-5 border border-border text-smoke hover:text-foreground transition-colors py-3 text-[10px] tracking-[0.2em] uppercase"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-destructive text-xs font-light">{error}</p>}
    </div>
  );
};

export default DriverPaperwork;
