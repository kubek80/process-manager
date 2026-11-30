import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Roboto is the portal's font (the designer's), upright and italic for emphasis; Inter is offered in
// Admin > Theming. Declaring a font fetches nothing: its files load only when text uses it.
import "@fontsource-variable/roboto";
import "@fontsource-variable/roboto/wght-italic.css";
import "@fontsource-variable/inter";
import "./styles.css";
import App from "./App";
import "./print.css";
import { installFocusRules } from "./lib/focus";
import { installFieldNames } from "./lib/fieldNames";

// focus never under a stuck bar, never lost, and on a new page its heading (src/lib/focus.ts);
// a field's name is its label, its hint and problem its description (src/lib/fieldNames.ts)
installFocusRules();
installFieldNames();

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
