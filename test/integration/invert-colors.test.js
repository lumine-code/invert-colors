const { mock, describe, beforeEach, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const windowService = require("../../spec/helpers/window-service");
const { Disposable } = require("lumine");

describe("invert-colors", () => {
  let workspaceElement, mainModule;

  beforeEach(async () => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);
    mainModule = (await lumine.packages.activatePackage("invert-colors")).mainModule;
  });

  function dispatch(command) {
    lumine.commands.dispatch(workspaceElement, command);
  }

  function trackedTarget() {
    const listeners = new Set();
    return {
      listeners,
      setInverted: mock.fn(),
      onDidDestroy(callback) {
        listeners.add(callback);
        return new Disposable(() => listeners.delete(callback));
      },
      dispose() {
        for (const callback of [...listeners]) callback();
      },
    };
  }

  function targetService(...viewers) {
    return {
      targetType: "pdf",
      observeTargets(callback) {
        for (const viewer of viewers) callback(viewer);
        return new Disposable();
      },
    };
  }

  it("marks the body for animated transitions", () => {
    assert.equal(document.body.classList.contains("invert-colors-transitions"), true);
  });

  it("preserves the scale transition on an icon button image alongside the filter", () => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "icon-button";
    button.setAttribute("aria-label", "About");
    const icon = document.createElement("img");
    icon.alt = "";
    button.appendChild(icon);
    const image = document.createElement("img");
    image.alt = "";
    globalThis.attachToDOM(button);
    globalThis.attachToDOM(image);

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      assert.equal(getComputedStyle(icon).transitionDuration, "0s");
      assert.equal(getComputedStyle(image).transitionDuration, "0s");
    } else {
      assert.equal(getComputedStyle(icon).transitionProperty, "filter, scale");
      assert.equal(getComputedStyle(icon).transitionDuration, "0.2s, 0.15s");
      assert.equal(getComputedStyle(image).transitionProperty, "filter");
    }
  });

  describe("toggle commands", () => {
    it("toggles workspace inversion", () => {
      dispatch("invert-colors:workspace");
      assert.equal(lumine.config.get("invert-colors.workspaceState"), true);
      assert.equal(document.body.classList.contains("invert-colors-workspace"), true);

      dispatch("invert-colors:workspace");
      assert.equal(lumine.config.get("invert-colors.workspaceState"), false);
      assert.equal(document.body.classList.contains("invert-colors-workspace"), false);
    });

    it("toggles editor inversion", () => {
      dispatch("invert-colors:editor");
      assert.equal(document.body.classList.contains("invert-colors-editor"), true);

      dispatch("invert-colors:editor");
      assert.equal(document.body.classList.contains("invert-colors-editor"), false);
    });

    it("toggles image inversion", () => {
      dispatch("invert-colors:image");
      assert.equal(document.body.classList.contains("invert-colors-image"), true);

      dispatch("invert-colors:image");
      assert.equal(document.body.classList.contains("invert-colors-image"), false);
    });

    it("applies state changes made directly through the config", () => {
      lumine.config.set("invert-colors.workspaceState", true);
      assert.equal(document.body.classList.contains("invert-colors-workspace"), true);
    });

    it("disables every inversion mode without enabling modes that are already off", () => {
      const categories = ["workspace", "editor", "image", "pdfView"];
      const viewer = trackedTarget();
      const edge = mainModule.consumeInversionProvider(targetService(viewer));
      try {
        for (const category of categories)
          lumine.config.set(`invert-colors.${category}State`, true);
        viewer.setInverted.mock.resetCalls();
        dispatch("invert-colors:disable-all");
        assert.deepEqual(
          categories.map((category) => lumine.config.get(`invert-colors.${category}State`)),
          categories.map(() => false),
        );
        for (const category of ["workspace", "editor", "image"])
          assert.equal(document.body.classList.contains(`invert-colors-${category}`), false);
        assert.deepEqual(
          viewer.setInverted.mock.calls.map((call) => call.arguments),
          [[false]],
        );

        dispatch("invert-colors:disable-all");
        assert.deepEqual(
          categories.map((category) => lumine.config.get(`invert-colors.${category}State`)),
          categories.map(() => false),
        );
        assert.deepEqual(
          viewer.setInverted.mock.calls.map((call) => call.arguments),
          [[false]],
        );
      } finally {
        edge.dispose();
      }
    });
  });

  describe("inversion provider consumption", () => {
    let viewer, disposable;

    beforeEach(() => {
      viewer = trackedTarget();
      disposable = mainModule.consumeInversionProvider({
        targetType: "pdf",
        observeTargets: (callback) => {
          callback(viewer);
          return new Disposable(() => {});
        },
      });
    });

    it("applies the inversion state to observed viewers", () => {
      lumine.config.set("invert-colors.pdfViewState", true);
      assert.equal(
        viewer.setInverted.mock.calls.some(
          ({ arguments: args }) => args.length === 1 && args[0] === true,
        ),
        true,
      );

      lumine.config.set("invert-colors.pdfViewState", false);
      assert.equal(
        viewer.setInverted.mock.calls.some(
          ({ arguments: args }) => args.length === 1 && args[0] === false,
        ),
        true,
      );
    });

    it("applies inversion when toggled by command", () => {
      dispatch("invert-colors:pdf-view");
      assert.equal(
        viewer.setInverted.mock.calls.some(
          ({ arguments: args }) => args.length === 1 && args[0] === true,
        ),
        true,
      );
    });

    it("restores viewers when the service is disposed", () => {
      lumine.config.set("invert-colors.pdfViewState", true);
      viewer.setInverted.mock.resetCalls();
      disposable.dispose();
      assert.equal(
        viewer.setInverted.mock.calls.some(
          ({ arguments: args }) => args.length === 1 && args[0] === false,
        ),
        true,
      );
    });
  });

  describe("inversion provider ownership", () => {
    it("removes only viewers owned by a disconnected edge", () => {
      const first = trackedTarget();
      const second = trackedTarget();
      const firstEdge = mainModule.consumeInversionProvider(targetService(first));
      const secondEdge = mainModule.consumeInversionProvider(targetService(second));
      try {
        lumine.config.set("invert-colors.pdfViewState", true);
        second.setInverted.mock.resetCalls();
        firstEdge.dispose();

        assert.ok(!(second.setInverted.mock.callCount() > 0));
        assert.equal(mainModule.inversionTargets.has(first), false);
        assert.equal(mainModule.inversionTargets.has(second), true);
        assert.equal(first.listeners.size, 0);
        lumine.config.set("invert-colors.pdfViewState", false);
        lumine.config.set("invert-colors.pdfViewState", true);
        assert.equal(
          second.setInverted.mock.calls.some(
            ({ arguments: args }) => args.length === 1 && args[0] === true,
          ),
          true,
        );
      } finally {
        firstEdge.dispose();
        secondEdge.dispose();
      }
    });

    it("shares a viewer and disposal listener until its final edge disconnects", () => {
      const viewer = trackedTarget();
      const service = targetService(viewer, viewer);
      const firstEdge = mainModule.consumeInversionProvider(service);
      const secondEdge = mainModule.consumeInversionProvider(service);
      try {
        lumine.config.set("invert-colors.pdfViewState", true);
        assert.equal(viewer.listeners.size, 1);
        viewer.setInverted.mock.resetCalls();
        firstEdge.dispose();

        assert.ok(!(viewer.setInverted.mock.callCount() > 0));
        assert.equal(mainModule.inversionTargets.has(viewer), true);
        assert.equal(viewer.listeners.size, 1);
        secondEdge.dispose();
        assert.deepEqual(
          viewer.setInverted.mock.calls.map((call) => call.arguments),
          [[false]],
        );
        assert.equal(mainModule.inversionTargets.has(viewer), false);
        assert.equal(viewer.listeners.size, 0);
      } finally {
        firstEdge.dispose();
        secondEdge.dispose();
      }
    });

    it("releases disposal listeners when a viewer closes before its edges", () => {
      const viewer = trackedTarget();
      const firstEdge = mainModule.consumeInversionProvider(targetService(viewer));
      const secondEdge = mainModule.consumeInversionProvider(targetService(viewer));
      viewer.dispose();
      viewer.setInverted.mock.resetCalls();
      firstEdge.dispose();
      secondEdge.dispose();

      assert.equal(mainModule.inversionTargets.has(viewer), false);
      assert.equal(viewer.listeners.size, 0);
      assert.ok(!(viewer.setInverted.mock.callCount() > 0));
    });

    it("ignores a late viewer callback after its edge is disposed", () => {
      const viewer = trackedTarget();
      let publish;
      const edge = mainModule.consumeInversionProvider({
        targetType: "pdf",
        observeTargets(callback) {
          publish = callback;
          return new Disposable();
        },
      });
      edge.dispose();
      publish(viewer);

      assert.equal(mainModule.inversionTargets.has(viewer), false);
      assert.equal(viewer.listeners.size, 0);
      assert.ok(!(viewer.setInverted.mock.callCount() > 0));
    });

    it("releases manual edges on deactivation without touching a new generation", async () => {
      const viewer = trackedTarget();
      const oldEdge = mainModule.consumeInversionProvider(targetService(viewer));
      await lumine.packages.deactivatePackage("invert-colors");
      assert.equal(viewer.listeners.size, 0);
      mainModule = (await lumine.packages.activatePackage("invert-colors")).mainModule;
      const newEdge = mainModule.consumeInversionProvider(targetService(viewer));
      try {
        viewer.setInverted.mock.resetCalls();
        oldEdge.dispose();

        assert.equal(mainModule.inversionTargets.has(viewer), true);
        assert.equal(viewer.listeners.size, 1);
        assert.ok(!(viewer.setInverted.mock.callCount() > 0));
      } finally {
        newEdge.dispose();
      }
    });
  });

  describe("generic inversion provider contract", () => {
    it("requires the provider contract and exposes no viewer-specific consumer", () => {
      assert.throws(() => mainModule.consumeInversionProvider(null), TypeError);
      assert.throws(() => mainModule.consumeInversionProvider({ observeTargets() {} }), TypeError);
      assert.throws(() => mainModule.consumeInversionProvider({ targetType: "pdf" }), TypeError);
      assert.equal(mainModule.consumePdfView, undefined);
    });

    it("ignores unsupported target categories without registering an observer", (t) => {
      const observeTargets = t.mock.fn();
      const edge = mainModule.consumeInversionProvider({
        targetType: "future-category",
        observeTargets,
      });
      assert.ok(!(observeTargets.mock.callCount() > 0));
      assert.equal(mainModule.inversionTargets.size, 0);
      assert.doesNotThrow(() => edge.dispose());
    });

    it("rejects a missing observation disposable and releases its entered targets", () => {
      const target = trackedTarget();
      lumine.config.set("invert-colors.pdfViewState", true);
      assert.throws(
        () =>
          mainModule.consumeInversionProvider({
            targetType: "pdf",
            observeTargets(callback) {
              callback(target);
            },
          }),
        TypeError,
      );
      assert.equal(mainModule.inversionTargets.has(target), false);
      assert.equal(target.listeners.size, 0);
      assert.deepEqual(target.setInverted.mock.calls.at(-1).arguments, [false]);
    });

    it("ignores malformed targets emitted by an opener without propagating errors", (t) => {
      const warning = t.mock.method(console, "warn", () => {});
      let publish;
      const edge = mainModule.consumeInversionProvider({
        targetType: "pdf",
        observeTargets(callback) {
          publish = callback;
          return new Disposable();
        },
      });
      try {
        assert.doesNotThrow(() => publish({}));
        assert.doesNotThrow(() => publish({ setInverted() {} }));
        assert.doesNotThrow(() => publish({ setInverted() {}, onDidDestroy() {} }));
        assert.equal(mainModule.inversionTargets.size, 0);
        assert.equal(warning.mock.callCount(), 1);
        const valid = trackedTarget();
        publish(valid);
        assert.equal(mainModule.inversionTargets.has(valid), true);
      } finally {
        edge.dispose();
      }
    });

    it("contains a failing target setter during publication", (t) => {
      t.mock.method(console, "warn", () => {});
      const target = trackedTarget();
      target.setInverted.mock.mockImplementation(() => {
        throw new Error("Renderer failed");
      });
      let edge;
      assert.doesNotThrow(() => {
        edge = mainModule.consumeInversionProvider(targetService(target));
      });
      try {
        assert.equal(mainModule.inversionTargets.has(target), false);
        assert.equal(target.listeners.size, 0);
      } finally {
        edge?.dispose();
      }
    });

    it("disposes a lifetime listener returned after the target synchronously destroys itself", (t) => {
      const lifetime = new Disposable();
      t.mock.method(lifetime, "dispose");
      const target = {
        setInverted: t.mock.fn(),
        onDidDestroy(callback) {
          callback();
          return lifetime;
        },
      };
      const edge = mainModule.consumeInversionProvider(targetService(target));
      try {
        assert.equal(lifetime.dispose.mock.callCount(), 1);
        assert.equal(mainModule.inversionTargets.has(target), false);
        assert.ok(!(target.setInverted.mock.callCount() > 0));
      } finally {
        edge.dispose();
      }
    });
  });

  describe("status-bar edge ownership", () => {
    let containers, edges;

    beforeEach(() => {
      containers = [];
      edges = [];
      lumine.config.set("invert-colors.statusIcon", true);
    });

    afterEach(() => {
      for (const edge of edges) edge.dispose();
      for (const container of containers) container.remove();
    });

    function statusBar() {
      const container = document.createElement("div");
      workspaceElement.appendChild(container);
      containers.push(container);
      return {
        container,
        addRightTile({ item }) {
          container.appendChild(item);
          return { destroy: () => item.remove() };
        },
      };
    }

    function connect(service) {
      const edge = mainModule.consumeStatusBar(windowService(service));
      edges.push(edge);
      return edge;
    }

    it("owns and updates one tile in each distinct status-bar provider", () => {
      const first = statusBar();
      const second = statusBar();
      const oldEdge = connect(first);
      connect(second);
      assert.notEqual(second.container.querySelector(".invert-colors-status"), null);
      oldEdge.dispose();

      assert.equal(first.container.querySelector(".invert-colors-status"), null);
      const tile = second.container.querySelector(".invert-colors-status");
      assert.notEqual(tile, null);
      lumine.config.set("invert-colors.imageState", true);
      assert.equal(tile.querySelector('[data-mode="image"]').classList.contains("active"), true);
      lumine.config.set("invert-colors.statusIcon", false);
      assert.equal(second.container.querySelector(".invert-colors-status"), null);
      lumine.config.set("invert-colors.statusIcon", true);
      assert.equal(second.container.querySelectorAll(".invert-colors-status").length, 1);
    });

    it("shares the same provider's tile until the final edge is removed", () => {
      const service = statusBar();
      const firstEdge = connect(service);
      const secondEdge = connect(service);
      assert.equal(service.container.querySelectorAll(".invert-colors-status").length, 1);
      firstEdge.dispose();
      assert.equal(service.container.querySelectorAll(".invert-colors-status").length, 1);
      secondEdge.dispose();
      assert.equal(service.container.querySelector(".invert-colors-status"), null);
    });

    it("retires a tile returned after its setting was disabled reentrantly", () => {
      const service = statusBar();
      const add = service.addRightTile;
      let first = true;
      service.addRightTile = (options) => {
        const tile = add(options);
        if (first) {
          first = false;
          lumine.config.set("invert-colors.statusIcon", false);
        }
        return tile;
      };
      connect(service);
      assert.equal(service.container.querySelector(".invert-colors-status"), null);
      lumine.config.set("invert-colors.statusIcon", true);
      assert.equal(service.container.querySelectorAll(".invert-colors-status").length, 1);
    });
  });

  describe("status bar integration", () => {
    beforeEach(async () => {
      await lumine.packages.activatePackage("status-bar");
    });

    it("shows a tile when the status icon setting is enabled", () => {
      assert.equal(workspaceElement.querySelector(".invert-colors-status"), null);
      lumine.config.set("invert-colors.statusIcon", true);
      assert.equal(workspaceElement.querySelectorAll(".invert-colors-status").length, 1);

      lumine.config.set("invert-colors.statusIcon", false);
      assert.equal(workspaceElement.querySelector(".invert-colors-status"), null);
    });

    it("preserves all states while hidden and restores their current indicators when shown", () => {
      const categories = ["workspace", "editor", "image", "pdfView"];
      lumine.config.set("invert-colors.workspaceState", true);
      lumine.config.set("invert-colors.pdfViewState", true);
      lumine.config.set("invert-colors.statusIcon", true);
      const initial = workspaceElement.querySelector(".invert-colors-status");
      assert.deepEqual(
        [...initial.querySelectorAll(".invert-colors-segment.active")].map(
          (item) => item.dataset.mode,
        ),
        ["workspace", "pdfView"],
      );

      lumine.config.set("invert-colors.statusIcon", false);
      assert.equal(initial.isConnected, false);
      assert.deepEqual(lumine.tooltips.findTooltips(initial), []);
      assert.deepEqual(lumine.contextMenu.templateForElement(initial), []);
      assert.deepEqual(
        categories.map((category) => lumine.config.get(`invert-colors.${category}State`)),
        [true, false, false, true],
      );
      lumine.config.set("invert-colors.workspaceState", false);
      lumine.config.set("invert-colors.imageState", true);
      assert.equal(document.body.classList.contains("invert-colors-image"), true);
      lumine.config.set("invert-colors.statusIcon", true);
      const restored = workspaceElement.querySelector(".invert-colors-status");
      assert.notEqual(restored, initial);
      assert.equal(workspaceElement.querySelectorAll(".invert-colors-status").length, 1);
      assert.deepEqual(
        [...restored.querySelectorAll(".invert-colors-segment.active")].map(
          (item) => item.dataset.mode,
        ),
        ["image", "pdfView"],
      );
    });

    it("releases the tile's resources on deactivation and recreates them for the current generation", async () => {
      lumine.config.set("invert-colors.statusIcon", true);
      lumine.config.set("invert-colors.editorState", true);
      const retired = workspaceElement.querySelector(".invert-colors-status");
      await lumine.packages.deactivatePackage("invert-colors");
      assert.equal(retired.isConnected, false);
      assert.equal(retired.onclick, null);
      assert.deepEqual(lumine.tooltips.findTooltips(retired), []);
      assert.deepEqual(lumine.contextMenu.templateForElement(retired), []);

      mainModule = (await lumine.packages.activatePackage("invert-colors")).mainModule;
      const current = workspaceElement.querySelector(".invert-colors-status");
      assert.notEqual(current, retired);
      assert.equal(workspaceElement.querySelectorAll(".invert-colors-status").length, 1);
      assert.equal(
        current.querySelector('[data-mode="editor"]').classList.contains("active"),
        true,
      );
      retired.click();
      assert.equal(lumine.config.get("invert-colors.editorState"), true);
      current.click();
      assert.equal(lumine.config.get("invert-colors.editorState"), false);
    });
  });
});
