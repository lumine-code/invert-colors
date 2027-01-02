const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("invert-colors status actions", () => {
  let main, lease, element, tile, window;
  const categories = ["workspace", "editor", "image", "pdfView"];
  const commands = categories.map((key) => `invert-colors:${key === "pdfView" ? "pdf-view" : key}`);

  beforeEach(async (t) => {
    window = lumine.workspace.getMainWindow();
    globalThis.attachToDOM(window.getElement());
    main = (await lumine.packages.activatePackage("invert-colors")).mainModule;
    for (const category of categories) lumine.config.set(`invert-colors.${category}State`, false);
    lumine.config.set("invert-colors.statusIcon", true);
    lease = main.consumeWindowStatusBar(
      {
        addRightTile({ item }) {
          assert.equal(element, undefined);
          element = item;
          window.getElement().appendChild(item);
          tile = { destroy: t.mock.fn(() => item.remove()) };
          return tile;
        },
      },
      { window, document: window.getDocument() },
    );
  });

  afterEach(async () => {
    lease.dispose();
    await lumine.packages.deactivatePackage("invert-colors");
    element = undefined;
  });

  function states() {
    return categories.map((category) => lumine.config.get(`invert-colors.${category}State`));
  }

  function menu() {
    return lumine.contextMenu.templateForElement(element);
  }

  it("shows four independent segments for every combination of inversion states", () => {
    assert.equal(element.querySelectorAll("svg").length, 1);
    const mark = element.querySelector('svg[aria-hidden="true"] .invert-colors-contrast');
    assert.equal(mark.getAttribute("d"), lumine.icons.getData("contrast", { set: "svg" }).d);
    const segments = [...element.querySelectorAll("path.invert-colors-segment")];
    assert.deepEqual(
      segments.map((segment) => segment.dataset.mode),
      categories,
    );
    for (let mask = 0; mask < 16; mask++) {
      const enabled = categories.map((_, index) => Boolean(mask & (1 << index)));
      for (const [index, category] of categories.entries())
        lumine.config.set(`invert-colors.${category}State`, enabled[index]);
      assert.deepEqual(
        segments.map((segment) => segment.classList.contains("active")),
        enabled,
        `state combination ${mask}`,
      );
      assert.deepEqual(
        menu()
          .filter((item) => item.type === "checkbox")
          .map((item) => item.checked),
        enabled,
        `menu state combination ${mask}`,
      );
      assert.deepEqual(states(), enabled);
      assert.ok(mark.isConnected, "Mode updates retain the central contrast symbol");
      assert.deepEqual(
        commands.map((command) =>
          lumine.commands.getCommandState(command, { target: window.getElement() }),
        ),
        enabled.map((checked) => ({ type: "checkbox", checked })),
        `application menu state combination ${mask}`,
      );
    }
  });

  it("offers each mode independently followed by the primary Disable All action", () => {
    const items = menu();
    assert.deepEqual(
      items.filter((item) => item.command).map((item) => item.command),
      [...commands, "invert-colors:disable-all"],
    );
    assert.deepEqual(
      items.slice(0, 4).map((item) => item.type),
      categories.map(() => "checkbox"),
    );
    assert.equal(items[4].type, "separator");
    assert.equal(items[5].command, "invert-colors:disable-all");
    for (const [index, command] of commands.entries()) {
      lumine.commands.dispatch(window.getElement(), command);
      assert.deepEqual(
        states(),
        categories.map((_, stateIndex) => stateIndex === index),
      );
      assert.deepEqual(
        menu()
          .filter((item) => item.type === "checkbox")
          .map((item) => item.checked),
        categories.map((_, stateIndex) => stateIndex === index),
      );
      lumine.commands.dispatch(window.getElement(), command);
      assert.deepEqual(
        states(),
        categories.map(() => false),
      );
    }
    for (const category of categories) lumine.config.set(`invert-colors.${category}State`, true);
    lumine.commands.dispatch(window.getElement(), menu()[5].command);
    assert.deepEqual(
      states(),
      categories.map(() => false),
    );
  });

  it("disables every mode on left click and stays disabled on a repeated click", (t) => {
    for (const category of categories) lumine.config.set(`invert-colors.${category}State`, true);
    const dispatch = t.mock.method(lumine.commands, "dispatch");
    element.click();
    assert.deepEqual(globalThis.callArgs(dispatch), [
      [window.getElement(), "invert-colors:disable-all"],
    ]);
    assert.deepEqual(
      states(),
      categories.map(() => false),
    );
    assert.equal(element.querySelectorAll(".invert-colors-segment.active").length, 0);
    element.click();
    assert.deepEqual(
      states(),
      categories.map(() => false),
    );
  });

  it("leaves the current states unchanged on a right click", (t) => {
    lumine.config.set("invert-colors.workspaceState", true);
    lumine.config.set("invert-colors.pdfViewState", true);
    const before = states();
    const dispatch = t.mock.method(lumine.commands, "dispatch");
    element.dispatchEvent(new MouseEvent("click", { button: 2 }));
    assert.equal(dispatch.mock.callCount(), 0);
    assert.deepEqual(states(), before);
  });

  it("exposes a keyboard button that disables inversion with Enter or Space", () => {
    assert.equal(element.getAttribute("role"), "button");
    assert.equal(element.tabIndex, 0);
    for (const key of ["Enter", " "]) {
      lumine.config.set("invert-colors.workspaceState", true);
      lumine.config.set("invert-colors.pdfViewState", true);
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      element.dispatchEvent(event);
      assert.equal(event.defaultPrevented, true);
      assert.deepEqual(
        states(),
        categories.map(() => false),
      );
    }
  });

  it("describes the current modes and the disable action in one ordinary tooltip", () => {
    const tooltips = lumine.tooltips.findTooltips(element);
    assert.equal(tooltips.length, 1);
    const [tooltip] = tooltips;
    assert.equal(tooltip.options.keyBindingCommand, "invert-colors:disable-all");
    assert.equal(tooltip.options.keyBindingExtra, undefined);
    const initial = tooltip.getTitle();
    assert.match(initial, /disable/i);
    lumine.config.set("invert-colors.imageState", true);
    assert.notEqual(tooltip.getTitle(), initial);
    assert.ok(tooltip.getTitle().includes("Images"));
    assert.ok(element.getAttribute("aria-label").includes("Images"));
    for (const category of categories) lumine.config.set(`invert-colors.${category}State`, true);
    for (const label of ["Workspace", "Editors", "Images", "PDF"])
      assert.ok(tooltip.getTitle().includes(label));
  });

  it("releases the tile, tooltip, menu and click handler when the service lease ends", () => {
    lumine.config.set("invert-colors.imageState", true);
    lease.dispose();
    assert.equal(tile.destroy.mock.callCount(), 1);
    assert.equal(element.isConnected, false);
    assert.equal(element.onclick, null);
    assert.equal(element.onkeydown, null);
    assert.deepEqual(lumine.tooltips.findTooltips(element), []);
    assert.deepEqual(menu(), []);
    element.click();
    assert.equal(lumine.config.get("invert-colors.imageState"), true);
    lease.dispose();
    assert.equal(tile.destroy.mock.callCount(), 1);
  });
});
