import { whileViewing } from "./ui";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { announce } from "../lib/announce";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { type AnyExtension, type Editor, textblockTypeInputRule } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import Bold from "@tiptap/extension-bold";
import Italic from "@tiptap/extension-italic";
import Heading from "@tiptap/extension-heading";
import { BulletList, ListItem, ListKeymap, OrderedList } from "@tiptap/extension-list";
import Blockquote from "@tiptap/extension-blockquote";
import Code from "@tiptap/extension-code";
import CodeBlock from "@tiptap/extension-code-block";
import HardBreak from "@tiptap/extension-hard-break";
import Link from "@tiptap/extension-link";
import { Dropcursor, Gapcursor, Placeholder, UndoRedo } from "@tiptap/extensions";
import { Bold as BoldIcon, Code as CodeIcon, Heading3, Heading4, Italic as ItalicIcon, Link2, List, ListOrdered, Quote, Redo2, SquareCode, Undo2 } from "lucide-react";
import { charCount, cleanRichHtml, thousands, validHref } from "../lib/richText";
import { headingPrompt } from "../lib/services";
import "../services.css";

/**
 * No shortcut with Ctrl and Alt together: on Windows that is AltGr, which types characters on
 * many keyboards (Ctrl+Alt+C is "ć" on a Polish one). Every extension's shortcuts go through here;
 * headings, a code block and back to a paragraph are then reached by their buttons only.
 */
export const withoutCtrlAlt = <E extends AnyExtension>(ext: E): E => ext.extend({
  addKeyboardShortcuts() {
    const keys = (this.parent?.() ?? {}) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(keys).filter(([k]) => !(/(^|-)Alt-/.test(k) && /(^|-)(Mod|Ctrl)-/.test(k))));
  },
}) as E;

/** The shortcut keys as this computer names them: ⌘ on a Mac, Ctrl elsewhere. */
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const keys = (k: string) => (MAC ? k.replace(/Ctrl\+/g, "⌘").replace(/Shift\+/g, "⇧") : k);

/**
 * The editor of a service's description (Admin › Services): formatting without writing HTML, from
 * the same allow-list as everything else (`src/lib/richText.ts`): paragraphs, two levels of
 * headings, bold, italic, lists, links (web pages and email addresses), quotes and code. Built on
 * Tiptap (ProseMirror, MIT): it builds no code at run time and loads nothing from elsewhere, and
 * its own styles are left out (`injectCSS: false`; ours are on tokens in services.css). What it
 * holds is cleaned before it reaches the lists' one draft (`cleanRichHtml`), and so is what is
 * pasted: from Word, Google Docs or a web page the allowed formatting stays and the rest goes. Its
 * own Undo and Redo work inside it; the page's Undo, Redo and Discard change what it shows.
 */
/**
 * A typed address as the link it means: a web or mail address as it is, an email address with
 * mailto:, a bare "example.com/x" or "www.example.org" with https:// added; null when it is none.
 */
export function linkOf(typed: string): string | null {
  const t = typed.trim();
  if (!t) return null;
  if (validHref(t)) return t;
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(t) && validHref(`mailto:${t}`)) return `mailto:${t}`;
  if (/^[^\s@/:]+\.[a-z]{2,}(?:[/?#][^\s]*)?$/i.test(t) && validHref(`https://${t}`)) return `https://${t}`;
  return null;
}

/** A list item without the Tab and Shift+Tab that would nest it: Tab moves the keyboard on, as everywhere. */
const ListItemNoTab = ListItem.extend({
  addKeyboardShortcuts() {
    const own = { ...(this.parent?.() ?? {}) };
    delete own.Tab; delete own["Shift-Tab"];
    return own;
  },
});
const LINK_HINT = "Write the whole address, starting with https:// (or mailto: for an email).";


/** The address of the link the cursor is in, also just after its last letter (where the mark ends). */
function linkAt(e: Editor): string {
  const href = e.getAttributes("link").href as string | undefined;
  if (href) return href;
  const { $from, empty } = e.state.selection;
  if (!empty) return "";
  const mark = $from.nodeBefore?.marks.find((x) => x.type.name === "link");
  return (mark?.attrs.href as string | undefined) ?? "";
}

/**
 * A code block begins with three backticks (or tildes) and a space or Enter. The word after them is
 * never taken for a language and swallowed: "```npm " stays text as typed.
 */
const PlainCodeBlock = CodeBlock.extend({
  addInputRules() {
    return [
      textblockTypeInputRule({ find: /^```[\s\n]$/, type: this.type }),
      textblockTypeInputRule({ find: /^~~~[\s\n]$/, type: this.type }),
    ];
  },
});

export default function RichEditor({ value, onChange, labelledBy, max, disabled }: {
  value: string; onChange: (html: string) => void; labelledBy: string; max: number;
  /** Why it cannot be changed now (viewing as somebody else): it shows, and nothing in it can be pressed or typed. */
  disabled?: string;
}) {
  const sent = useRef(value); // what this editor last gave the page
  const typed = useRef(false); // whether the person changed the text since it was last shown
  const linkId = useId();
  const editor = useEditor({
    injectCSS: false,
    extensions: [
      // Tab always leaves the editor, in a list too: a list item is not nested by Tab (nothing swallows it)
      Document, Paragraph, Text, Bold, Italic, Heading.configure({ levels: [3, 4] }), BulletList, OrderedList, ListItemNoTab, ListKeymap,
      Blockquote, Code, PlainCodeBlock, HardBreak, Dropcursor, Gapcursor, UndoRedo,
      // an empty paragraph under one of the usual headings says quietly what goes there
      Placeholder.configure({
        showOnlyCurrent: false, showOnlyWhenEditable: true,
        placeholder: ({ editor: e, node, pos }) => {
          // asked while a new content is being applied, the editor's state can still be the earlier
          // one: only a paragraph that is really at `pos` there is answered (the next pass is right)
          if (node.type.name !== "paragraph" || pos > e.state.doc.content.size || e.state.doc.nodeAt(pos) !== node) return "";
          const at = e.state.doc.resolve(pos), before = at.index() > 0 ? at.parent.child(at.index() - 1) : null;
          return before?.type.name === "heading" ? headingPrompt(before.textContent) : "";
        },
      }),
      Link.configure({ openOnClick: false, autolink: true, linkOnPaste: true, protocols: ["mailto"], defaultProtocol: "https", isAllowedUri: (url) => validHref(url), HTMLAttributes: { target: null, rel: null, class: null } }),
    ].map((e) => withoutCtrlAlt(e as AnyExtension)),
    content: value,
    editorProps: {
      attributes: { class: "rich-edit-area", "data-field": "description", role: "textbox", "aria-multiline": "true", "aria-labelledby": labelledBy },
      // a paste keeps only the allowed formatting, whatever it came from
      transformPastedHTML: (html) => cleanRichHtml(html),
    },
    onUpdate: ({ editor: e }) => {
      const html = cleanRichHtml(e.getHTML());
      sent.current = html;
      typed.current = true;
      onChange(html);
    },
  });
  // the page's Undo, Redo or Discard changed the description: show it, and start the editor's own
  // history afresh, so that its Undo never reaches back across the page's
  useEffect(() => {
    if (!editor || value === sent.current) return;
    sent.current = value;
    typed.current = false;
    editor.commands.setContent(value || "", { emitUpdate: false });
    const now = editor.state;
    editor.view.updateState(EditorState.create({ doc: now.doc, plugins: now.plugins, selection: now.selection }));
    setShown((n) => n + 1); // the count under the box follows at once
  }, [editor, value]);
  const [, setShown] = useState(0);
  // viewing as somebody else: the text shows, nothing can be typed
  useEffect(() => { editor?.setEditable(!disabled, false); }, [editor, disabled]);
  // what the editor shows as on (bold, a heading…) only while it, or its toolbar, has the keyboard
  const [within, setWithin] = useState(false);
  const toolbar = useRef<HTMLDivElement>(null);
  const [stop, setStop] = useState(0); // the toolbar's one Tab stop
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? {
      bold: e.isActive("bold"), italic: e.isActive("italic"), h3: e.isActive("heading", { level: 3 }), h4: e.isActive("heading", { level: 4 }),
      bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"), quote: e.isActive("blockquote"), code: e.isActive("code"), block: e.isActive("codeBlock"),
      href: linkAt(e), undo: e.can().undo(), redo: e.can().redo(),
    } : null),
  });
  const [linking, setLinking] = useState<string | null>(null); // the address being typed, null: closed
  if (!editor || !state) return <p className="muted small">Loading the editor…</p>;
  const chain = () => editor.chain().focus();
  let index = 0;
  // the Tab stop is never a button that cannot be pressed (Undo with nothing to undo): then Bold
  const stopOff = (stop === 10 && !state.undo) || (stop === 11 && !state.redo);
  const blocked = disabled;
  const tool = (label: string, shortcut: string, Icon: typeof BoldIcon, on: boolean | null, run: () => void, off = false, expanded?: boolean) => {
    const at = index++;
    const name = `${label}${shortcut ? ` (${keys(shortcut)})` : ""}`;
    return (
      <button type="button" className="icon-btn" aria-label={name} title={name} tabIndex={at === (stopOff ? 0 : stop) ? 0 : -1} data-at={at}
        {...(on === null ? {} : { "aria-pressed": within && on })} {...(expanded === undefined ? {} : { "aria-expanded": expanded })}
        disabled={off && !blocked} {...whileViewing(blocked).props} onFocus={() => setStop(at)} onMouseDown={(e) => e.preventDefault()} onClick={run}><Icon size={16} aria-hidden="true" /></button>
    );
  };
  // one Tab stop: the arrows go through the buttons that can be pressed, Home and End to the first and last
  const roam = (e: KeyboardEvent) => {
    const all = [...(toolbar.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === "ArrowRight" ? all[(i + 1) % all.length] : e.key === "ArrowLeft" ? all[(i - 1 + all.length) % all.length]
      : e.key === "Home" ? all[0] : e.key === "End" ? all[all.length - 1] : null;
    if (!to) return;
    e.preventDefault();
    to.focus();
  };
  const applyLink = () => {
    const typed = (linking ?? "").trim();
    const url = linkOf(typed);
    if (!typed) { if (state.href) removeLink(); }
    else if (url) chain().extendMarkRange("link").setLink({ href: url }).run();
    else return;
    setLinking(null);
  };
  // the cursor may stand just after the link's last letter: the range is found from either side
  function removeLink() {
    const { $from } = editor!.state.selection;
    const inside = !!(editor!.getAttributes("link").href);
    if (!inside && $from.nodeBefore?.marks.some((m) => m.type.name === "link")) chain().setTextSelection($from.pos - 1).extendMarkRange("link").unsetLink().setTextSelection($from.pos).run();
    else chain().extendMarkRange("link").unsetLink().run();
    setLinking(null);
  }
  const typedLink = (linking ?? "").trim();
  const fixedLink = linkOf(typedLink);
  // counted as the server counts (characters of what is stored), and what was stored, until it is
  // changed: the editor's own way of writing the same text is never "to fix" just for being opened
  const length = charCount(typed.current ? cleanRichHtml(editor.getHTML()) : value);
  return (
    <div className="rich-editor" onFocus={() => setWithin(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setWithin(false); }}>
      {/* the groups wrap together on a narrow screen, never one button apart from its group */}
      <div ref={toolbar} className="rich-tools" role="toolbar" aria-label="Formatting" aria-disabled={blocked ? true : undefined} onKeyDown={roam}>
        <span className="rich-group">
          {tool("Bold", "Ctrl+B", BoldIcon, state.bold, () => chain().toggleBold().run())}
          {tool("Italic", "Ctrl+I", ItalicIcon, state.italic, () => chain().toggleItalic().run())}
        </span>
        <span className="sep" aria-hidden="true" />
        <span className="rich-group">
          {tool("Heading", "", Heading3, state.h3, () => chain().toggleHeading({ level: 3 }).run())}
          {tool("Subheading", "", Heading4, state.h4, () => chain().toggleHeading({ level: 4 }).run())}
          {tool("Bulleted list", "Ctrl+Shift+8", List, state.bullet, () => chain().toggleBulletList().run())}
          {tool("Numbered list", "Ctrl+Shift+7", ListOrdered, state.ordered, () => chain().toggleOrderedList().run())}
          {tool("Quote", "Ctrl+Shift+B", Quote, state.quote, () => chain().toggleBlockquote().run())}
        </span>
        <span className="sep" aria-hidden="true" />
        <span className="rich-group">
          {tool("Code", "Ctrl+E", CodeIcon, state.code, () => chain().toggleCode().run())}
          {tool("Code block", "", SquareCode, state.block, () => chain().toggleCodeBlock().run())}
          {tool("Link", "", Link2, null, () => setLinking(linking === null ? state.href : null), false, linking !== null)}
        </span>
        <span className="sep" aria-hidden="true" />
        <span className="rich-group">
          {tool("Undo", "Ctrl+Z", Undo2, null, () => chain().undo().run(), !state.undo)}
          {tool("Redo", "Ctrl+Shift+Z", Redo2, null, () => chain().redo().run(), !state.redo)}
        </span>
      </div>
      {blocked && <p className="muted small rich-blocked">{blocked}</p>}
      {linking !== null && (
        // the box closes when the keyboard leaves it (Tab onwards to the text, or back to the toolbar)
        <form className="rich-link" onSubmit={(e) => { e.preventDefault(); if (typedLink && !fixedLink) { announce(LINK_HINT); return; } applyLink(); }}
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setLinking(null); }}>
          <input autoFocus value={linking} placeholder="https://… or mailto:team@company.com" aria-label="Address of the link" aria-describedby={`${linkId}-hint`}
            onChange={(e) => setLinking(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setLinking(null); editor.commands.focus(); } }} />
          <button type="submit" className="btn small" aria-disabled={(typedLink ? !fixedLink : !state.href) || undefined}>{typedLink || !state.href ? "Apply" : "Remove the link"}</button>
          {/* offered whenever the cursor is in a link, whatever is typed in the box */}
          {!!state.href && !!typedLink && <button type="button" className="btn small" onClick={removeLink}>Remove the link</button>}
          <button type="button" className="btn small ghost" onClick={() => { setLinking(null); editor.commands.focus(); }}>Cancel</button>
          <span className="muted small" id={`${linkId}-hint`}>{!!typedLink && !fixedLink ? LINK_HINT : !!typedLink && fixedLink && fixedLink !== typedLink ? `It will open ${fixedLink}` : ""}</span>
        </form>
      )}
      <EditorContent editor={editor} />
      <span className={`rich-count ${length > max ? "over" : ""}`.trim()}>{length > max ? `${thousands(length)} of ${thousands(max)} characters with the formatting: shorten it` : `${thousands(length)} of ${thousands(max)} characters with the formatting`}</span>
    </div>
  );
}
