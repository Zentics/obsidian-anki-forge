import { describe, expect, it } from "vitest";
import {
  applyRemoteCards,
  duplicateCardKeys,
  insertMarkers,
  parseMarkdown,
  separateInlineForgeMarkers,
} from "../src/parser";
import { extractMediaPaths } from "../src/media";
import {
  markdownToAnki,
  preserveEquivalentMarkdown,
  renderCard,
} from "../src/render";

describe("Markdown scanner", () => {
  it("reads a separator-ended question with a list after a blank line", () => {
    const source = "Goals?::\n\n- Confidentiality\n- Integrity\n- Availability\nNext?::Answer";
    const [card, next] = parseMarkdown(source).cards;
    expect(card).toMatchObject({
      kind: "basic",
      front: "Goals?",
      back: "- Confidentiality\n- Integrity\n- Availability",
      markerOffset: source.indexOf("Next?"),
    });
    expect(next?.back).toBe("Answer");
    expect(markdownToAnki(card!.back)).toContain("<ul>");
  });

  it("preserves multiline separators, tags, and IDs when pulling Anki edits", () => {
    const source = "Goals?=> #security\n\nFirst paragraph.\n\nSecond paragraph.\n^af-goals\n";
    const options = { inlineSeparator: "=>" };
    const [card] = parseMarkdown(source, options).cards;
    expect(card).toMatchObject({
      back: "First paragraph.\n\nSecond paragraph.",
      key: "goals",
    });
    const updated = applyRemoteCards(source, [{
      card: card!,
      value: { kind: "basic", front: "Goals?", back: "- New answer", tags: ["security"] },
    }]);
    expect(updated).toBe("Goals?=> #security\n- New answer\n^af-goals\n");
    expect(parseMarkdown(updated, options).cards[0]?.key).toBe("goals");
  });

  it("keeps card boundaries and ignores an unanswered separator", () => {
    const source = "Empty?::\n\nTagged? #card\nA tagged answer.\nBlock?::\nA block answer.\n# Heading\nInline?::An inline answer.";
    expect(parseMarkdown(source).cards.map(({ front, back }) => [front, back])).toEqual([
      ["Tagged?", "A tagged answer."],
      ["Block?", "A block answer."],
      ["Inline?", "An inline answer."],
    ]);
  });

  it("preserves spaces in embedded media paths", () => {
    expect(
      extractMediaPaths("![[Pasted image 20260805144412.png|323]]"),
    ).toEqual(["Pasted image 20260805144412.png"]);
  });
  it("renders bare underline tags while leaving other HTML and code escaped", () => {
    expect(markdownToAnki("<u>Which command</u> opens **settings**?"))
      .toContain("<u>Which command</u> opens <strong>settings</strong>?");
    expect(markdownToAnki('`<u>code</u>` <u class="x"> <script>alert(1)</script>'))
      .toContain('<code>&lt;u&gt;code&lt;/u&gt;</code> &lt;u class=&quot;x&quot;&gt; &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(markdownToAnki(String.raw`\<u>literal\</u>`)).toContain("&lt;u&gt;literal&lt;/u&gt;");
  });

  it("handles encoded, literal-percent, and remote image paths", () => {
    expect(extractMediaPaths("![x](Pasted%20image.png) ![y](100%.png) ![z](https://example.com/x.png)"))
      .toEqual(["Pasted image.png", "100%.png"]);
    const html = markdownToAnki("![x](Pasted%20image.png) ![y](https://example.com/x.png)");
    expect(html).toContain('src="pasted%20image.png"');
    expect(html).toContain('src="https://example.com/x.png"');
    expect(markdownToAnki("![x](<Pasted image.png>)"))
      .toContain('src="pasted%20image.png"');
  });
  it("renders wiki images as HTML elements rather than escaped markup", () => {
    const html = markdownToAnki("![[Pasted image 20260805144412.png|323]]");
    expect(html).toContain('<img src="pasted%20image%2020260805144412.png"');
    expect(html).not.toContain("&lt;img");
  });
  it("preserves original math when Anki only normalizes rendered HTML", () => {
    const original = String.raw`$x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}$`;
    const stripParagraph = (html: string) =>
      html.replace(/^<p>|<\/p>\n?$/g, "");
    const normalizedByAnki = markdownToAnki(original)
      .replace("<p>", "<div>")
      .replace("</p>", "</div>");
    const normalizeBlocks = (html: string) =>
      stripParagraph(html.replace(/^<div>|<\/div>\n?$/g, ""));

    expect(
      preserveEquivalentMarkdown(normalizedByAnki, original, normalizeBlocks),
    ).toBe(original);
    expect(
      preserveEquivalentMarkdown("<div>(y)</div>", original, normalizeBlocks),
    ).toBe("(y)");
  });
  it("preserves multiline math when Anki changes its line layout", () => {
    const original = String.raw`$$
x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}
$$`;
    const ankiHtml = String.raw`<div>\[x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}\]</div>`;
    const htmlToMarkdown = (html: string) =>
      html
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/?(?:p|div)>/gi, "")
        .trim();

    expect(preserveEquivalentMarkdown(ankiHtml, original, htmlToMarkdown)).toBe(
      original,
    );
  });
  it("does not insert HTML line breaks inside display math", () => {
    const rendered = markdownToAnki(String.raw`$$
\begin{aligned}
x &= 1 \\
y &= 2
\end{aligned}
$$`);
    const math = rendered.match(/\\\[([\s\S]*?)\\\]/)?.[1];
    expect(math).toContain("\\begin{aligned}");
    expect(math).not.toContain("<br");
  });
  it("leaves math-looking text inside code unchanged when rendering", () => {
    const fenced = markdownToAnki("```text\n$$not math$$\n```");
    expect(fenced).toContain("$$not math$$");
    expect(fenced).not.toContain(String.raw`\[not math\]`);
    const inline = markdownToAnki("The literal `$x$` is code.");
    expect(inline).toContain("$x$");
    expect(inline).not.toContain(String.raw`\(x\)`);
  });
  it("renders real multiline math beside fenced code and inline code", () => {
    const source = "```text\n$$literal$$\n```\n\n$$\nx^2 + y^2\n$$\n\n`$literal$` and $z^2$";
    const html = markdownToAnki(source);
    expect(html).toContain("$$literal$$");
    expect(html).toContain("\\[\nx^2 + y^2\n\\]");
    expect(html).toContain("$literal$");
    expect(html).toContain(String.raw`\(z^2\)`);
  });
  it("renders math after a literal unmatched backtick", () => {
    expect(markdownToAnki("A stray `\n\n$$x=1$$"))
      .toContain(String.raw`\[x=1\]`);
  });
  it("does not confuse user text with its display-math placeholder", () => {
    const rendered = markdownToAnki(
      "ANKIFORGEDISPLAYMATH0TOKEN\n\n$$x^2$$",
    );
    expect(rendered).toContain("ANKIFORGEDISPLAYMATH0TOKEN");
    expect(rendered).toContain(String.raw`\[x^2\]`);
  });
  it("restores multiline math layout when other Anki text changed", () => {
    const original = String.raw`Old explanation
$$
\begin{aligned}
x &= 1 \\
y &= 2
\end{aligned}
$$`;
    const remote = String.raw`<div>New explanation</div><div>\[\begin{aligned}x &= 1 \\ y &= 2\end{aligned}\]</div>`;
    const pulled = preserveEquivalentMarkdown(remote, original, (html) =>
      html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/?div>/gi, "\n").trim(),
    );
    expect(pulled).toContain(String.raw`$$
\begin{aligned}
x &= 1 \\
y &= 2
\end{aligned}
$$`);
  });
  it("does not discard meaningful whitespace edits in math text", () => {
    const original = String.raw`$$
\text{prey population}
$$`;
    const pulled = preserveEquivalentMarkdown(
      String.raw`<div>\[\text{preypopulation}\]</div>`,
      original,
      (html) => html.replace(/<\/?div>/gi, "").trim(),
    );
    expect(pulled).toBe(String.raw`$$
\text{preypopulation}
$$`);
  });
  it("converts math created in Anki back to Obsidian math syntax", () => {
    const htmlToMarkdown = (html: string) =>
      html.replace(/<\/?(?:p|div)>/gi, "").trim();
    expect(
      preserveEquivalentMarkdown(
        String.raw`<div>\[\int_x^y f(x) dx\]</div>`,
        "No math yet",
        htmlToMarkdown,
      ),
    ).toBe(String.raw`$$
\int_x^y f(x) dx
$$`);
    expect(
      preserveEquivalentMarkdown(
        String.raw`<div>The value is \(x^2\)</div>`,
        "The value changed",
        htmlToMarkdown,
      ),
    ).toBe("The value is $x^2$");
  });
  it("keeps cloze syntax only in the visible cloze field", () => {
    const card = parseMarkdown("Learn {1:this} and {2:that}\n").cards[0]!;
    const fields = renderCard(card, "obsidian://source");
    expect(fields).not.toHaveProperty("ForgeMarkdown");
    expect("Cloze" in fields && fields.Cloze).toContain("{{c1::this}}");
  });
  it("parses compatible card styles and context", () => {
    const doc = parseMarkdown(
      `---\nanki-deck: Study::Biology\ntags: #school #bio/cells\n---\n# Cells\nMitochondria::Powerhouse #exam\nCapital of France:::Paris\nRemember ==ATP==\nPrompt only #card-spaced\n`,
    );
    expect(doc.deck).toBe("Study::Biology");
    expect(doc.cards.map((c) => c.kind)).toEqual([
      "basic",
      "reversed",
      "cloze",
      "spaced",
    ]);
    expect(doc.cards[0]?.context).toEqual(["Cells"]);
    expect(doc.cards[0]?.tags).toEqual(["school", "bio::cells", "exam"]);
    expect(doc.cards[2]?.front).toContain("{{c1::ATP}}");
  });
  it("parses ordinary YAML frontmatter tags", () => {
    const doc = parseMarkdown(
      "---\nanki-deck: Study\ntags: [school, bio/cells]\n---\nQ::A\n",
    );
    expect(doc.globalTags).toEqual(["school", "bio::cells"]);
    expect(doc.cards[0]?.tags).toEqual(["school", "bio::cells"]);
  });

  it("ignores syntax inside fenced code", () => {
    const doc = parseMarkdown(
      "```ts\nconst fake = 'Question::Answer';\n```\nReal::Card\n",
    );
    expect(doc.cards).toHaveLength(1);
    expect(doc.cards[0]?.front).toBe("Real");
  });

  it("inserts stable markers without corrupting offsets", () => {
    const source = "One::1\nTwo::2\n";
    const parsed = parseMarkdown(source);
    let id = 0;
    const result = insertMarkers(source, parsed.cards, () => `key-${++id}`);
    expect(result.source).toBe("One::1\n^af-key-1\nTwo::2\n^af-key-2\n");
    expect(parseMarkdown(result.source).cards.map((c) => c.key)).toEqual([
      "key-1",
      "key-2",
    ]);
  });
  it("keeps adjacent cards separate through a pull round trip", () => {
    const source = "One::1\n^af-one\nTwo::2\n^af-two\n";
    const cards = parseMarkdown(source).cards;
    const pulled = applyRemoteCards(
      source,
      cards.map((card) => ({ card, value: { ...card } })),
    );
    const reparsed = parseMarkdown(pulled).cards;

    expect(pulled).toBe(source);
    expect(
      reparsed.map(({ key, front, back }) => ({ key, front, back })),
    ).toEqual([
      { key: "one", front: "One", back: "1" },
      { key: "two", front: "Two", back: "2" },
    ]);
  });

  it("puts a block ID on its own line when the file has no final newline", () => {
    const source = "One::1";
    const result = insertMarkers(
      source,
      parseMarkdown(source).cards,
      () => "key",
    );
    expect(result.source).toBe("One::1\n^af-key\n");
    expect(parseMarkdown(result.source).cards[0]?.back).toBe("1");
  });
  it("repairs early inline Forge block IDs", () => {
    expect(separateInlineForgeMarkers("Question::Answer^af-key")).toBe(
      "Question::Answer\n^af-key",
    );
  });
  it("ignores fully struck cards", () => {
    expect(
      parseMarkdown("~~Retired::Card~~\nLive::Card\n").cards.map(
        (c) => c.front,
      ),
    ).toEqual(["Live"]);
  });
  it("strikes deleted cards without disturbing neighboring content", () => {
    const source = "Keep::This\nDelete::This\n^af-doomed\nAfter::This\n";
    const cards = parseMarkdown(source).cards;
    const result = applyRemoteCards(source, [], [cards[1]!]);
    expect(result).toBe(
      "Keep::This\n~~Delete::This~~\n^af-doomed\nAfter::This\n",
    );
  });
  it("never treats LaTeX or code braces as clozes", () => {
    const source =
      "Math $\\frac{a}{b}$ and {real}\nCode `const x = {a: 1}` and {2:outside}\nEscaped \\{literal\\}\n";
    const cards = parseMarkdown(source).cards;
    expect(cards).toHaveLength(2);
    expect(cards[0]?.front).toContain("$\\frac{a}{b}$");
    expect(cards[0]?.front).toContain("{{c1::real}}");
    expect(cards[1]?.front).toContain("`const x = {a: 1}`");
    expect(cards[1]?.front).toContain("{{c2::outside}}");
  });
  it("ignores braces throughout multiline display math", () => {
    expect(
      parseMarkdown("$$\n\\frac{a}{b}\n$$\nOutside {cloze}\n").cards.map(
        (c) => c.front,
      ),
    ).toEqual(["Outside {{c1::cloze}}"]);
  });
  it("does not let display-math delimiters in inline code hide later cards", () => {
    const source = "First::A\nExample `$$` in prose\nSecond::B\n";
    const doc = parseMarkdown(source);
    expect(doc.diagnostics).toEqual([]);
    expect(doc.cards.map((card) => card.front)).toEqual(["First", "Second"]);
  });
  it("does not let escaped display-math delimiters hide later cards", () => {
    const source = String.raw`First::A
Literal \$$ in prose
Second::B
`;
    const doc = parseMarkdown(source);
    expect(doc.diagnostics).toEqual([]);
    expect(doc.cards.map((card) => card.front)).toEqual(["First", "Second"]);
  });
  it("does not create a card from separators inside an open display-math block", () => {
    const source = "$$x::y\n$$\nQ::A\n";
    const doc = parseMarkdown(source);
    expect(doc.diagnostics).toEqual([]);
    expect(doc.cards.map((card) => card.front)).toEqual(["Q"]);
  });
  it("does not let an unclosed inline code span hide later cards", () => {
    const doc = parseMarkdown("Example `$$\nQ::A\n");
    expect(doc.diagnostics).toEqual([]);
    expect(doc.cards.map((card) => card.front)).toEqual(["Q"]);
  });
  it("ignores display math and card syntax inside a multiline HTML comment", () => {
    const source = "First::A\n<!--\n$$\nHidden::Card\n-->\nSecond::B\n";
    const doc = parseMarkdown(source);
    expect(doc.diagnostics).toEqual([]);
    expect(doc.cards.map((card) => card.front)).toEqual(["First", "Second"]);
  });
  it("keeps two display-math blocks in one tagged answer with a marker", () => {
    const source = "Q #card\n$$\nx=1\n$$\n\n$$\ny=2\n$$\n^af-q\nNext::B\n";
    const doc = parseMarkdown(source);
    expect(doc.diagnostics).toEqual([]);
    expect(doc.cards.map((card) => card.key)).toEqual(["q", undefined]);
    expect(doc.cards[0]?.back).toContain("$$\n\n$$\ny=2\n$$");
  });
  it("keeps a tagged answer across a blank line before protected syntax", () => {
    for (const protectedText of [
      "<!--\nFake::Card\n-->",
      "```text\nFake::Card\n```",
      "$$\nx::y\n$$",
    ]) {
      const source = `Q #card\nFirst\n\n${protectedText}\nSecond\n^af-q\nNext::B\n`;
      const doc = parseMarkdown(source);
      expect(doc.diagnostics).toEqual([]);
      expect(doc.cards.map((card) => card.key)).toEqual(["q", undefined]);
      expect(doc.cards[0]?.back).toContain("Second");
    }
  });
  it.each([
    "Q::$$\nx=1\n\n\\frac{a}{b}\n$$\nNext::A\n",
    "Q::Answer $$\nx=1\n$$\nNext::A\n",
    "Q #card\nFirst\n\n$$\nx=1\n$$\n^af-existing\nNext::A\n",
    "Q::$$\r\nx=1\r\n$$\r\nNext::A\r\n",
  ])("round-trips card markers around multiline math", (source) => {
    const first = parseMarkdown(source);
    expect(first.diagnostics).toEqual([]);
    expect(first.cards).toHaveLength(2);
    const before = first.cards.map((card) => ({
      kind: card.kind,
      front: card.front,
      back: card.back,
    }));
    let next = 0;
    const marked = insertMarkers(source, first.cards, () => `new-${++next}`).source;
    const after = parseMarkdown(marked);
    expect(after.diagnostics).toEqual([]);
    expect(after.cards.map((card) => ({
      kind: card.kind,
      front: card.front,
      back: card.back,
    }))).toEqual(before);
    expect(after.cards.map((card) => card.key)).toEqual([
      first.cards[0]?.key ?? "new-1",
      first.cards[0]?.key ? "new-1" : "new-2",
    ]);
  });

  it("parses multiline tagged answers as one card", () => {
    const cards = parseMarkdown(
      "Why? #card\nBecause line one\nand line two\n\nNext::Card\n",
    ).cards;
    expect(cards).toHaveLength(2);
    expect(cards[0]?.back).toBe("Because line one\nand line two");
  });
  it("separates a multiline card from an adjacent inline card", () => {
    const source = "Why? #card\nBecause\nNext::Card\n";
    const cards = parseMarkdown(source).cards;
    expect(cards.map(({ front, back }) => ({ front, back }))).toEqual([
      { front: "Why?", back: "Because" },
      { front: "Next", back: "Card" },
    ]);

    let index = 0;
    const marked = insertMarkers(
      source,
      cards,
      () => ["multi", "inline"][index++]!,
    );
    expect(marked.source).toBe(
      "Why? #card\nBecause\n^af-multi\nNext::Card\n^af-inline\n",
    );
    expect(
      parseMarkdown(marked.source).cards.map(({ key, front, back }) => ({
        key,
        front,
        back,
      })),
    ).toEqual([
      { key: "multi", front: "Why?", back: "Because" },
      { key: "inline", front: "Next", back: "Card" },
    ]);
  });
  it("places a multiline card marker after an entire display-math answer", () => {
    const source = String.raw`Solve this #card
$$
x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}
$$
Next::Card
`;
    const cards = parseMarkdown(source).cards;
    expect(cards).toHaveLength(2);
    expect(cards[0]?.back).toContain(
      String.raw`\frac{-b \pm \sqrt{b^2 - 4ac}}{2a}`,
    );

    let index = 0;
    const marked = insertMarkers(
      source,
      cards,
      () => ["math", "inline"][index++]!,
    ).source;
    expect(marked).toContain("\n$$\n^af-math\nNext::Card");
    expect(marked).not.toContain("$$\n^af-math\nx =");
    expect(parseMarkdown(marked).cards.map((card) => card.key)).toEqual([
      "math",
      "inline",
    ]);
  });
  it("keeps multiline display math in a spaced inline card answer", () => {
    const source = String.raw`Find the equilibria :: $$
\begin{cases}
ax-bxy=0 \\
-cy+dxy=0
\end{cases}
$$
Next::Card
`;
    const cards = parseMarkdown(source).cards;
    expect(cards).toHaveLength(2);
    expect(cards[0]?.front).toBe("Find the equilibria");
    expect(cards[0]?.back).toBe(String.raw`$$
\begin{cases}
ax-bxy=0 \\
-cy+dxy=0
\end{cases}
$$`);

    let index = 0;
    const marked = insertMarkers(
      source,
      cards,
      () => ["math", "next"][index++]!,
    ).source;
    expect(marked).toContain("\\end{cases}\n$$\n^af-math\nNext::Card");
    expect(marked).not.toContain("Find the equilibria :: $$\n^af-math");

    const reparsed = parseMarkdown(marked).cards;
    expect(reparsed.map((card) => card.key)).toEqual(["math", "next"]);
    const fields = renderCard(reparsed[0]!, "source");
    expect("Back" in fields && fields.Back).toContain(String.raw`\[`);
    expect("Back" in fields && fields.Back).toContain(String.raw`\begin{cases}`);
    expect("Back" in fields && fields.Back).toContain(String.raw`\]`);
  });
  it("preserves tagged multiline syntax when applying an Anki edit", () => {
    const source = "Why? #card\nOld answer\n^af-key\n";
    const card = parseMarkdown(source).cards[0]!;
    const updated = applyRemoteCards(source, [
      { card, value: { ...card, back: "New answer" } },
    ]);
    expect(updated).toBe("Why? #card\nNew answer\n^af-key\n");
  });
  it("promotes an inline card when Anki adds a multiline answer", () => {
    const source = "Why?::Old answer\n^af-key\n";
    const card = parseMarkdown(source, { cardTag: "flashcard" }).cards[0]!;
    const updated = applyRemoteCards(source, [
      { card, value: { ...card, back: "Line one\nLine two" } },
    ]);
    expect(updated).toBe("Why? #flashcard\nLine one\nLine two\n^af-key\n");
    expect(
      parseMarkdown(updated, { cardTag: "flashcard" }).cards[0]?.back,
    ).toBe("Line one\nLine two");
  });
  it("does not discard tags that merely begin with the card-tag name", () => {
    expect(parseMarkdown("Q::A #cardiology\n").cards[0]?.tags).toEqual([
      "cardiology",
    ]);
  });
  it("does not copy inherited frontmatter tags onto edited card lines", () => {
    const source =
      "---\ntags: [school, parser/check]\n---\nQuestion::Old\n^af-key\n";
    const doc = parseMarkdown(source);
    const updated = applyRemoteCards(
      source,
      [
        {
          card: doc.cards[0]!,
          value: {
            ...doc.cards[0]!,
            back: "New",
            tags: ["school", "parser::check", "anki-only"],
          },
        },
      ],
      [],
      doc.globalTags,
    );
    expect(updated).toContain("Question::New #anki-only\n^af-key");
    expect(updated).not.toContain("Question::New #school");
    expect(updated).not.toContain("Question::New #parser/check");
  });
  it("keeps Anki paragraphs together until an existing Forge marker", () => {
    const source =
      "Why is the sky blue? #card\nShorter wavelengths scatter more strongly.\n^af-sky\nNext::Card\n^af-next\n";
    const card = parseMarkdown(source).cards[0]!;
    const pulled = applyRemoteCards(source, [
      {
        card,
        value: {
          ...card,
          back: "Shorter wavelengths\n\nscatter more strongly.",
        },
      },
    ]);
    const reparsed = parseMarkdown(pulled);
    expect(reparsed.cards.map((item) => item.key)).toEqual(["sky", "next"]);
    expect(reparsed.cards[0]?.back).toBe(
      "Shorter wavelengths\n\nscatter more strongly.",
    );
    expect(
      insertMarkers(pulled, reparsed.cards, () => "unexpected").keys,
    ).toEqual([]);
  });
  it("round-trips Anki-created display math in a multiline card", () => {
    const source = "Why is the sky blue? #card\nShorter wavelengths\n^af-sky\n";
    const card = parseMarkdown(source).cards[0]!;
    const back = preserveEquivalentMarkdown(
      String.raw`<div>Shorter wavelengths</div><div><br></div><div>scatter more</div><div>\[\int_x^y f(x) dx\]</div>`,
      card.back,
      (html) =>
        html
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<\/?div>/gi, "\n")
          .trim(),
    );
    const pulled = applyRemoteCards(source, [
      { card, value: { ...card, back } },
    ]);
    const reparsed = parseMarkdown(pulled).cards[0]!;
    expect(reparsed.key).toBe("sky");
    expect(reparsed.back).toContain("$$\n\\int_x^y f(x) dx\n$$");
    const fields = renderCard(reparsed, "source");
    expect("Back" in fields).toBe(true);
    const rendered = "Back" in fields ? fields.Back : "";
    expect(rendered).toContain(String.raw`\[`);
    expect(rendered).toContain(String.raw`\int_x^y f(x) dx`);
    expect(rendered).toContain(String.raw`\]`);
  });
  it("keeps fenced code inside a multiline answer", () => {
    const source =
      "Explain #card\n```ts\nconst answer = { value: 42 };\n```\nNext::Card\n";
    const cards = parseMarkdown(source).cards;
    expect(cards).toHaveLength(2);
    expect(cards[0]?.back).toContain("const answer = { value: 42 };");
    expect(cards[1]?.front).toBe("Next");
  });
  it("treats configured card tags as literal text", () => {
    const cards = parseMarkdown("Question #[\nAnswer\n", {
      cardTag: "[",
    }).cards;
    expect(cards).toHaveLength(1);
    expect(cards[0]?.back).toBe("Answer");
  });
  it("detects duplicate Forge keys", () => {
    const cards = parseMarkdown("One::1\n^af-same\nTwo::2\n^af-same\n").cards;
    expect(duplicateCardKeys(cards)).toEqual(["same"]);
  });
  it("does not parse separators or tags inside inline code and math", () => {
    const source =
      "`std::vector::iterator`\n$left::right$\nReal::Card `#literal` #actual\n";
    const cards = parseMarkdown(source).cards;
    expect(cards).toHaveLength(1);
    expect(cards[0]?.front).toBe("Real");
    expect(cards[0]?.tags).toEqual(["actual"]);
  });
  it.each([
    ["---\nanki-deck: Math\nCard::Hidden\n", "Unterminated YAML frontmatter"],
    ["```ts\nCard::Hidden\n", "Unterminated code fence"],
    ["$$\nCard::Hidden\n", "Unterminated display math"],
  ])("diagnoses an unterminated protected region", (source, message) => {
    const parsed = parseMarkdown(source);
    expect(parsed.diagnostics.map((item) => item.message)).toContain(message);
  });
  it("diagnoses an unterminated protected region in a multiline card", () => {
    const parsed = parseMarkdown("Question #card\n$$\nx = 2\nNext::Card\n");
    expect(parsed.diagnostics.map((item) => item.message)).toContain(
      "Unterminated display math in card answer",
    );
  });
});
