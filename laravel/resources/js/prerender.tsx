/** Build step: writes the home page as HTML for PageController to embed. */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import HomePage from "./pages/HomePage";

writeFileSync(fileURLToPath(new URL("./home.html", import.meta.url)), renderToStaticMarkup(<HomePage />));
