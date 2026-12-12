# DC Desk - free web tools

Two free tools from DC Desk, published as static pages on GitHub Pages. No build
step, no server, no account, no network calls.

- **DocNumber Builder** (`index.html`) - the front page. Builds consistent
  project document numbers and keeps a numbering register you can search and
  export to Excel.
- **Order Invoice Generator** (`invoices.html`) - one invoice PDF per order from
  the order export an Amazon seller downloads from Seller Central.

Both run entirely in the browser. Nothing is uploaded anywhere and there is no
sign-in.

## Files

| File | What it is |
| --- | --- |
| `index.html` | DocNumber Builder. One self-contained page: styles, tool code and the bundled JSZip/Excel export are all inside it |
| `invoices.html` | Order Invoice Generator page |
| `style.css` | Styles for the invoice page. Two columns on desktop, one on a phone |
| `app.js` | Invoice page glue: read the file, normalise it, draw the PDF, save it |
| `csv.js` | Reads the tab/comma separated order export and normalises orders |
| `invoice.js` | English invoice layout, returns PDF bytes |
| `arabic.js` | Arabic shaping and right-to-left layout, returns PDF bytes |
| `pdf.js` | Minimal PDF writer |
| `qrcode.js` | QR encoder |
| `zatca.js` | ZATCA (Saudi) five-tag QR payload |
| `noto-arabic.js` | Noto Sans Arabic Regular, base64, so the page needs no font file |
| `NOTO-LICENSE.txt` | SIL Open Font License 1.1 for the font above |

## Trying it

- DocNumber Builder: the number preview updates as you pick the parts. Press
  **Add to register** and the number is listed in the register table below.
- Invoice Generator: press **Try it with sample data**.

All sample data and codes are made up: invented order ids, buyers, sellers,
projects and document codes. No real company or project appears anywhere.

## Where the files came from

Both tools were already built and shipped inside DC Desk products. This
repository publishes them as normal web pages:

- `index.html` is `DocNumber_Builder_Free.html` from the free pack (v1.3), with
  a short bilingual note and the store links added above the DC Desk footer, a
  page title, a favicon, and a link to the invoice tool in the footer. The tool
  code itself is unchanged.
- `invoices.html` and the invoice modules come from the Chrome extension of the
  same tool (0.4.3), free tier only, with these changes: the extension's "Open in
  a tab" button and Chrome Web Store rating link removed (they used
  `chrome.tabs` and `chrome.runtime`), the paid-version notice card and its
  mail-app link removed, extension-only and dead reconciliation CSS dropped, the
  fixed 720px body minimum replaced with a layout that collapses to one column
  under 880px, and the Arabic font moved from `fonts/` to the repository root.
  There was no `chrome.storage` to replace: the invoice tool never saved
  anything and still does not.

DocNumber Builder keeps its register in `localStorage` under `docnumber.v1`, and
says so in a banner at the top of the page. It is the only thing either tool
stores, and it never leaves the browser.

## Licence

The font is Noto Sans Arabic under the SIL Open Font License 1.1; see
`NOTO-LICENSE.txt`. Everything else is DC Desk's own code.
