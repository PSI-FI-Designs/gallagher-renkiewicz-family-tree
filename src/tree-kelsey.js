import "@fontsource/cormorant-garamond/latin-500.css";
import "@fontsource/cormorant-garamond/latin-500-italic.css";
import "@fontsource/cormorant-garamond/latin-600.css";
import "@fontsource/outfit/latin-400.css";
import "@fontsource/outfit/latin-500.css";
import "./tree.css";
import { initFamilyTree } from "./tree-app.js";
import { kelseyConfig } from "./data/kelsey-data.js";

initFamilyTree(kelseyConfig);
