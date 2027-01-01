# Credify site

Static HTML, CSS and JavaScript, served by GitHub Pages from this repository. There is no build step. `package.json` only holds development tooling.

## Design

- Read `DESIGN.md` before any visual or copy change. Its tokens are the source of truth for design decisions; `styles/credify.css` is the implementation.
- When a design decision changes, update `DESIGN.md` and the CSS in the same change. Nothing syncs them automatically.
- Run `npm install` once, then `npm run design:lint` after editing `DESIGN.md`. It must report 0 errors.
- `npm run design:spec` prints the file format and the lint rules.
