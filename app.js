/**
 * Sardar G Malai Chaap Junction (by The North Spice)
 * Interactive Menu, Cart State, and WhatsApp Order Transfer
 */

(function () {
  "use strict";

  const CART_STORAGE_KEY = "sardarg_cart_v1";
  const DETAILS_STORAGE_KEY = "sardarg_customer_v1";

  // Application state
  const state = {
    searchQuery: "",
    selectedCategory: "all",
    quickFilter: "all", // all | bestseller | half-full | under-150
    selectedVariants: {}, // { itemId: variantKey }
    cart: loadJson(CART_STORAGE_KEY, []),
    customer: loadJson(DETAILS_STORAGE_KEY, {
      orderType: "Delivery",
      name: "",
      phone: "",
      address: "",
      location: null, // { lat, lng, mapsLink, accuracy }
      tableNo: "",
      instructions: "",
    }),
    previewOpen: false,
  };

  // Lookup map for quick item access
  const itemLookup = new Map();
  MENU_CATEGORIES.forEach((cat) => {
    cat.items.forEach((item) => {
      itemLookup.set(item.id, { ...item, categoryName: cat.name, categoryId: cat.id });
      if (item.variants) {
        const keys = Object.keys(item.variants);
        // Default to "half" if available so price feels approachable, else first key
        state.selectedVariants[item.id] = keys.includes("half") ? "half" : keys[0];
      }
    });
  });

  // DOM refs
  const els = {
    headerCartCount: document.getElementById("headerCartCount"),
    headerCartTotal: document.getElementById("headerCartTotal"),
    mobileCartBar: document.getElementById("mobileCartBar"),
    mobileCartCount: document.getElementById("mobileCartCount"),
    mobileCartTotal: document.getElementById("mobileCartTotal"),
    categoryRail: document.getElementById("categoryRail"),
    menuContainer: document.getElementById("menuContainer"),
    resultsMeta: document.getElementById("resultsMeta"),
    searchInput: document.getElementById("searchInput"),
    searchClear: document.getElementById("searchClear"),
    quickFilters: document.getElementById("quickFilters"),
    drawerBackdrop: document.getElementById("drawerBackdrop"),
    cartDrawer: document.getElementById("cartDrawer"),
    drawerBody: document.getElementById("drawerBody"),
    drawerFooter: document.getElementById("drawerFooter"),
    clearCartBtn: document.getElementById("clearCartBtn"),
    partyForm: document.getElementById("partyForm"),
    toast: document.getElementById("toast"),
  };

  // ---------------- Utilities ----------------
  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota errors
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatINR(amount) {
    const rounded = Math.round(Number(amount) * 100) / 100;
    const isWhole = Number.isInteger(rounded);
    return (
      "₹" +
      rounded.toLocaleString("en-IN", {
        minimumFractionDigits: isWhole ? 0 : 2,
        maximumFractionDigits: 2,
      })
    );
  }

  function capitalize(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function getItemPriceInfo(item) {
    if (item.isMrp) {
      return { price: 0, label: "On MRP", variant: null, isMrp: true };
    }
    if (item.variants) {
      const vKey = state.selectedVariants[item.id] || Object.keys(item.variants)[0];
      return {
        price: item.variants[vKey],
        label: capitalize(vKey),
        variant: vKey,
        isMrp: false,
      };
    }
    return { price: item.price, label: null, variant: null, isMrp: false };
  }

  function getItemImageInfo(item, variantKey = null) {
    if (item.variantImages) {
      const vKey = variantKey || state.selectedVariants[item.id] || Object.keys(item.variantImages)[0];
      if (item.variantImages[vKey]) {
        return { src: item.variantImages[vKey], fit: item.imageFit || "cover" };
      }
    }
    if (item.image) {
      return { src: item.image, fit: item.imageFit || "cover" };
    }
    return null;
  }

  function makeCartKey(itemId, variant) {
    return variant ? `${itemId}__${variant}` : `${itemId}__std`;
  }

  function getCartEntry(itemId, variant) {
    const key = makeCartKey(itemId, variant);
    return state.cart.find((entry) => entry.key === key);
  }

  function getCartTotals() {
    let count = 0;
    let subtotal = 0;
    let hasMrp = false;
    state.cart.forEach((entry) => {
      count += entry.qty;
      if (entry.isMrp) {
        hasMrp = true;
      } else {
        subtotal += entry.price * entry.qty;
      }
    });
    const taxRate = typeof RESTAURANT_CONFIG.taxRate === "number" ? RESTAURANT_CONFIG.taxRate : 0.05;
    const gst = Math.round(subtotal * taxRate * 100) / 100;
    const minDelivery = Number(RESTAURANT_CONFIG.minDeliveryAmount ?? 300);
    const baseDeliveryFee = Number(RESTAURANT_CONFIG.deliveryFee ?? 30);
    const deliveryShortfall = Math.max(0, Math.round((minDelivery - subtotal) * 100) / 100);
    const deliveryEligible = subtotal >= minDelivery;
    const isDelivery = state.customer.orderType === "Delivery";
    const deliveryFee = isDelivery && count > 0 && !deliveryEligible ? baseDeliveryFee : 0;
    const grandTotal = Math.round((subtotal + gst + deliveryFee) * 100) / 100;
    return { count, subtotal, gst, deliveryFee, baseDeliveryFee, grandTotal, hasMrp, minDelivery, deliveryShortfall, deliveryEligible };
  }

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove("show");
    }, 2200);
  }

  // ---------------- Cart Actions ----------------
  function addToCart(itemId, variant = null) {
    const item = itemLookup.get(itemId);
    if (!item) return;

    const chosenVariant = item.variants
      ? variant || state.selectedVariants[itemId] || Object.keys(item.variants)[0]
      : null;
    const price = item.isMrp
      ? 0
      : chosenVariant
        ? item.variants[chosenVariant]
        : item.price;

    const key = makeCartKey(itemId, chosenVariant);
    const existing = state.cart.find((e) => e.key === key);

    if (existing) {
      existing.qty += 1;
    } else {
      state.cart.push({
        key,
        itemId: item.id,
        name: item.name,
        variant: chosenVariant ? capitalize(chosenVariant) : null,
        price,
        isMrp: Boolean(item.isMrp),
        qty: 1,
      });
    }

    persistCartAndRefresh();
    const label = chosenVariant ? ` (${capitalize(chosenVariant)})` : "";
    showToast(`Added ${item.name}${label}`);
  }

  function updateCartQty(key, delta) {
    const idx = state.cart.findIndex((e) => e.key === key);
    if (idx === -1) return;
    state.cart[idx].qty += delta;
    if (state.cart[idx].qty <= 0) {
      state.cart.splice(idx, 1);
    }
    persistCartAndRefresh();
  }

  function clearCart() {
    if (!state.cart.length) return;
    state.cart = [];
    persistCartAndRefresh();
    showToast("Cart cleared");
  }

  function persistCartAndRefresh() {
    saveJson(CART_STORAGE_KEY, state.cart);
    updateCartIndicators();
    renderMenu();
    if (els.cartDrawer.classList.contains("open")) {
      renderCartDrawer();
    }
  }

  function updateCartIndicators() {
    const { count, subtotal, grandTotal, hasMrp } = getCartTotals();
    const totalLabel = hasMrp && subtotal === 0 ? "MRP" : hasMrp ? `${formatINR(grandTotal)}+` : formatINR(grandTotal);
    els.headerCartCount.textContent = count;
    els.headerCartTotal.textContent = count > 0 ? totalLabel : "Cart";

    els.mobileCartCount.textContent = `${count} item${count === 1 ? "" : "s"} in cart`;
    els.mobileCartTotal.textContent = totalLabel;
    els.mobileCartBar.classList.toggle("visible", count > 0);
    els.clearCartBtn.style.display = count > 0 ? "inline-flex" : "none";
  }

  // ---------------- WhatsApp Message Builder ----------------
  function buildWhatsAppOrderMessage() {
    const { subtotal, gst, deliveryFee, grandTotal, hasMrp } = getCartTotals();
    const c = state.customer;
    const lines = [];

    lines.push(`🍽️ *NEW ORDER — ${RESTAURANT_CONFIG.brandName.toUpperCase()} ${RESTAURANT_CONFIG.brandSubtitle.toUpperCase()}*`);
    lines.push(`_(by ${RESTAURANT_CONFIG.parentBrand})_`);
    lines.push(`--------------------------------`);
    lines.push(`📦 *Order Type:* ${c.orderType}`);
    if (c.name.trim()) lines.push(`👤 *Name:* ${c.name.trim()}`);
    if (c.phone.trim()) lines.push(`📞 *Phone:* ${c.phone.trim()}`);
    if (c.orderType === "Delivery" && c.address.trim()) {
      lines.push(`📍 *Address:* ${c.address.trim()}`);
    }
    if (c.orderType === "Delivery" && c.location && c.location.mapsLink) {
      lines.push(`🗺️ *Location Pin:* ${c.location.mapsLink}`);
    }
    if (c.orderType === "Dine-In" && c.tableNo.trim()) {
      lines.push(`🪑 *Table No:* ${c.tableNo.trim()}`);
    }
    lines.push(`--------------------------------`);
    lines.push(`*ORDER ITEMS:*`);

    state.cart.forEach((entry, i) => {
      const variantText = entry.variant ? ` (${entry.variant})` : "";
      const priceText = entry.isMrp ? "On MRP" : formatINR(entry.price * entry.qty);
      lines.push(`${i + 1}. ${entry.name}${variantText} x ${entry.qty} = ${priceText}`);
    });

    lines.push(`--------------------------------`);
    const mrpSuffix = hasMrp ? " + MRP items" : "";
    lines.push(`🧾 *Subtotal (excl. GST):* ${formatINR(subtotal)}${mrpSuffix}`);
    lines.push(`🏛️ *GST (5%):* ${formatINR(gst)}`);
    if (c.orderType === "Delivery") {
      lines.push(`🛵 *Delivery Fee:* ${deliveryFee > 0 ? formatINR(deliveryFee) : "Free"}`);
    }
    lines.push(`💰 *Grand Total (incl. GST):* ${formatINR(grandTotal)}${mrpSuffix}`);

    if (c.instructions.trim()) {
      lines.push(`--------------------------------`);
      lines.push(`📝 *Instructions:* ${c.instructions.trim()}`);
    }

    lines.push(``);
    lines.push(`Please call ${RESTAURANT_CONFIG.displayPhone} after ordering to confirm your order. Thank you! 🙏`);

    return lines.join("\n");
  }

  function sendOrderToWhatsApp() {
    if (!state.cart.length) {
      showToast("Your cart is empty!");
      return;
    }
    const nameInput = document.getElementById("custName");
    const phoneInput = document.getElementById("custPhone");
    const locationBtn = document.getElementById("shareLocationBtn");

    if (!state.customer.name.trim()) {
      if (nameInput) nameInput.focus();
      showToast("Please enter your name before sending");
      return;
    }

    const phoneDigits = state.customer.phone.replace(/\D/g, "");
    if (phoneDigits.length < 10) {
      if (phoneInput) phoneInput.focus();
      showToast("Please enter a valid 10-digit mobile number");
      return;
    }

    const hasLocationPin = Boolean(state.customer.location && state.customer.location.mapsLink);
    if (state.customer.orderType === "Delivery" && !hasLocationPin) {
      if (locationBtn) {
        locationBtn.scrollIntoView({ behavior: "smooth", block: "center" });
        locationBtn.classList.add("needs-attention");
        locationBtn.focus();
      }
      showToast("Please share your current location pin for Delivery");
      return;
    }

    const msg = buildWhatsAppOrderMessage();
    const url = `https://wa.me/${RESTAURANT_CONFIG.whatsappNumber}?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    showToast(`Please call ${RESTAURANT_CONFIG.displayPhone} after ordering to confirm!`);
  }

  async function copyOrderMessage() {
    const msg = buildWhatsAppOrderMessage();
    try {
      await navigator.clipboard.writeText(msg);
      showToast("Order summary copied to clipboard!");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = msg;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      showToast("Order summary copied!");
    }
  }

  // ---------------- Category Rail & Filtering ----------------
  function renderCategoryRail() {
    const allChip = `<button class="cat-chip ${state.selectedCategory === "all" ? "active" : ""}" data-cat="all">All Menu</button>`;
    const chips = MENU_CATEGORIES.map(
      (cat) =>
        `<button class="cat-chip ${state.selectedCategory === cat.id ? "active" : ""}" data-cat="${cat.id}">${escapeHtml(cat.shortName)} (${cat.items.length})</button>`
    ).join("");
    els.categoryRail.innerHTML = allChip + chips;
  }

  function matchesFilters(item) {
    // Search query
    if (state.searchQuery) {
      const q = state.searchQuery.toLowerCase();
      const hay = `${item.name} ${item.note || ""} ${item.tag || ""} ${item.categoryName}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    // Quick filter
    if (state.quickFilter === "bestseller" && !item.bestseller) return false;
    if (state.quickFilter === "half-full" && (!item.variants || !("half" in item.variants))) return false;
    if (state.quickFilter === "under-150") {
      if (item.isMrp) return true;
      const minPrice = item.variants ? Math.min(...Object.values(item.variants)) : item.price;
      if (minPrice > 150) return false;
    }
    return true;
  }

  function renderMenu() {
    const categoriesToShow =
      state.selectedCategory === "all"
        ? MENU_CATEGORIES
        : MENU_CATEGORIES.filter((c) => c.id === state.selectedCategory);

    let totalMatches = 0;
    const htmlBlocks = [];

    categoriesToShow.forEach((cat) => {
      const filtered = cat.items
        .map((it) => ({ ...it, categoryName: cat.name }))
        .filter(matchesFilters);

      if (!filtered.length) return;
      totalMatches += filtered.length;

      const hasAnyPhoto = filtered.some((item) => Boolean(item.image || item.variantImages));
      const cardsHtml = filtered.map((item) => renderMenuCard(item, hasAnyPhoto)).join("");
      htmlBlocks.push(`
        <section class="menu-category-block" id="cat-${cat.id}">
          <div class="category-heading">
            <div class="category-heading-left">
              <h3>${escapeHtml(cat.name)}</h3>
              <p>${escapeHtml(cat.subtitle)}</p>
            </div>
            <span class="category-item-count">${filtered.length} ${filtered.length === 1 ? "item" : "items"}</span>
          </div>
          <div class="items-grid ${hasAnyPhoto ? "" : "no-photo-grid"}">
            ${cardsHtml}
          </div>
        </section>
      `);
    });

    if (totalMatches === 0) {
      els.resultsMeta.textContent = "Showing 0 dishes";
      els.menuContainer.innerHTML = `
        <div class="empty-state">
          <h3>No dishes match your filter</h3>
          <p>Try searching for Malai Chaap, Paneer Tikka, Momos, Dal Makhni, or reset your filters.</p>
          <button class="btn-primary" id="resetFiltersBtn">Show Full Menu</button>
        </div>
      `;
      const resetBtn = document.getElementById("resetFiltersBtn");
      if (resetBtn) {
        resetBtn.addEventListener("click", () => {
          state.searchQuery = "";
          state.selectedCategory = "all";
          state.quickFilter = "all";
          els.searchInput.value = "";
          els.searchClear.classList.remove("visible");
          syncQuickFilterUI();
          renderCategoryRail();
          renderMenu();
        });
      }
      return;
    }

    const totalMenuCount = itemLookup.size;
    els.resultsMeta.textContent =
      totalMatches === totalMenuCount
        ? `Showing all ${totalMenuCount} pure-veg dishes across ${MENU_CATEGORIES.length} categories`
        : `Showing ${totalMatches} matching dish${totalMatches === 1 ? "" : "es"}`;

    els.menuContainer.innerHTML = htmlBlocks.join("");
  }

  function renderMenuCard(item, showMediaSlot = true) {
    const info = getItemPriceInfo(item);
    const imgInfo = getItemImageInfo(item, info.variant);
    const entry = getCartEntry(item.id, info.variant);
    const inCartAny = state.cart.some((e) => e.itemId === item.id);

    // Media slot (exact item photo, or subtle pastel placeholder in mixed grids)
    let mediaHtml = "";
    if (showMediaSlot) {
      if (imgInfo) {
        mediaHtml = `
          <div class="card-media ${imgInfo.fit === "contain" ? "fit-contain" : ""}">
            <img src="${escapeHtml(imgInfo.src)}" alt="${escapeHtml(item.name)}" loading="lazy" decoding="async" />
          </div>
        `;
      } else {
        mediaHtml = `
          <div class="card-media card-media-placeholder" aria-hidden="true">
            <span class="placeholder-veg"><span class="veg-mark"></span> 100% Pure Veg</span>
            <span class="placeholder-label">Photo coming soon</span>
          </div>
        `;
      }
    }

    // Badges
    const tagBadges = [];
    if (item.bestseller) {
      tagBadges.push(`<span class="item-tag bestseller">★ Bestseller</span>`);
    }
    if (item.tag) {
      tagBadges.push(`<span class="item-tag">${escapeHtml(item.tag)}</span>`);
    }

    // Variant toggle buttons
    let variantHtml = "";
    if (item.variants) {
      const keys = Object.keys(item.variants);
      const buttons = keys
        .map((k) => {
          const active = k === info.variant ? "active" : "";
          const lbl = capitalize(k);
          return `<button class="variant-btn ${active}" data-action="variant" data-id="${item.id}" data-variant="${escapeHtml(k)}">${escapeHtml(lbl)} • ${formatINR(item.variants[k])}</button>`;
        })
        .join("");
      variantHtml = `<div class="variant-toggle" role="group" aria-label="Portion size">${buttons}</div>`;
    }

    // Price label
    const priceHtml = info.isMrp
      ? `<span class="item-price mrp">On MRP</span>`
      : `<span class="item-price">${formatINR(info.price)}</span>`;

    // Add button or stepper
    const actionHtml = entry
      ? `<div class="qty-stepper">
           <button data-action="dec" data-key="${escapeHtml(entry.key)}" aria-label="Decrease quantity">−</button>
           <span>${entry.qty}</span>
           <button data-action="inc" data-key="${escapeHtml(entry.key)}" aria-label="Increase quantity">+</button>
         </div>`
      : `<button class="add-btn" data-action="add" data-id="${item.id}">+ Add</button>`;

    return `
      <article class="menu-card ${showMediaSlot ? "with-media" : "compact"} ${inCartAny ? "in-cart" : ""}">
        ${mediaHtml}
        <div class="card-content">
          <div class="card-top">
            <div class="card-badges">
              <span class="veg-mark" title="100% Pure Veg"></span>
              ${tagBadges.join("")}
            </div>
            <h4 class="item-name">${escapeHtml(item.name)}</h4>
            ${item.note ? `<p class="item-note">${escapeHtml(item.note)}</p>` : ""}
            ${variantHtml}
          </div>
          <div class="card-bottom">
            ${priceHtml}
            ${actionHtml}
          </div>
        </div>
      </article>
    `;
  }

  // ---------------- Cart Drawer ----------------
  function openCartDrawer() {
    renderCartDrawer();
    els.drawerBackdrop.classList.add("open");
    els.cartDrawer.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function closeCartDrawer() {
    els.drawerBackdrop.classList.remove("open");
    els.cartDrawer.classList.remove("open");
    document.body.style.overflow = "";
  }

  function renderCartDrawer() {
    const { count, subtotal, gst, deliveryFee, baseDeliveryFee, grandTotal, hasMrp, minDelivery, deliveryShortfall, deliveryEligible } = getCartTotals();

    if (count === 0) {
      els.drawerBody.innerHTML = `
        <div class="cart-empty">
          <div class="cart-empty-icon">🛒</div>
          <h3>Your cart is empty</h3>
          <p>Browse our 100% pure veg menu and add your favorite malai chaap, rolls, momos, gravies & shakes.</p>
          <button class="btn-primary" id="browseFromCartBtn">Explore Menu</button>
        </div>
      `;
      els.drawerFooter.innerHTML = "";
      document.getElementById("browseFromCartBtn")?.addEventListener("click", () => {
        closeCartDrawer();
        document.getElementById("menu")?.scrollIntoView({ behavior: "smooth" });
      });
      return;
    }

    const itemsHtml = state.cart
      .map((entry) => {
        const meta = entry.isMrp
          ? "Charged on MRP"
          : `${entry.variant ? entry.variant + " • " : ""}${formatINR(entry.price)} each`;
        const lineTotal = entry.isMrp ? "MRP" : formatINR(entry.price * entry.qty);
        const itemDef = itemLookup.get(entry.itemId);
        const thumbInfo = itemDef ? getItemImageInfo(itemDef, entry.variant) : null;
        const thumbHtml = thumbInfo
          ? `<img class="cart-item-thumb ${thumbInfo.fit === "contain" ? "fit-contain" : ""}" src="${escapeHtml(thumbInfo.src)}" alt="${escapeHtml(entry.name)}" loading="lazy" />`
          : "";
        return `
          <div class="cart-item">
            ${thumbHtml}
            <div class="cart-item-info">
              <div class="cart-item-title">
                <span class="veg-mark"></span>
                <span>${escapeHtml(entry.name)}</span>
              </div>
              <div class="cart-item-meta">${escapeHtml(meta)}</div>
            </div>
            <div class="cart-item-right">
              <span class="cart-item-subtotal">${lineTotal}</span>
              <div class="cart-qty-sm">
                <button data-action="dec" data-key="${escapeHtml(entry.key)}" aria-label="Remove one">−</button>
                <span>${entry.qty}</span>
                <button data-action="inc" data-key="${escapeHtml(entry.key)}" aria-label="Add one">+</button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    const c = state.customer;
    const hasPin = Boolean(c.location && c.location.mapsLink);
    const locationControlHtml = hasPin
      ? `<div class="location-chip">
           <span class="location-chip-text">
             ✓ <strong>Location pin attached</strong>
             <a href="${escapeHtml(c.location.mapsLink)}" target="_blank" rel="noopener noreferrer">View Pin</a>
           </span>
           <button type="button" class="location-remove-btn" id="removeLocationBtn" aria-label="Remove location pin">×</button>
         </div>`
      : `<button type="button" class="location-btn" id="shareLocationBtn">
           <span>📍</span>
           <span id="shareLocationLabel">Share My Current Location</span>
         </button>`;

    const addressField =
      c.orderType === "Delivery"
        ? `<div class="form-group">
             <label class="form-label">Current Location Pin * <span class="req-note">(Required for Delivery)</span></label>
             ${locationControlHtml}
             <p class="location-hint">Tap to attach a clickable Google Maps pin to your WhatsApp order.</p>
           </div>
           <div class="form-group">
             <label class="form-label" for="custAddress">Flat / House No. & Landmark (Optional)</label>
             <textarea class="form-textarea" id="custAddress" placeholder="e.g. House no. 12, near park, Sector-14">${escapeHtml(c.address)}</textarea>
           </div>`
        : c.orderType === "Dine-In"
          ? `<div class="form-group">
               <label class="form-label" for="custTable">Table Number (Optional)</label>
               <input class="form-input" id="custTable" type="text" placeholder="e.g. Table 4" value="${escapeHtml(c.tableNo)}" />
             </div>`
          : "";

    const previewMsg = buildWhatsAppOrderMessage();

    els.drawerBody.innerHTML = `
      <div class="cart-items-list">${itemsHtml}</div>

      <div class="order-details-card">
        <h4>Your Order Details</h4>
        <div class="order-type-tabs" role="tablist">
          ${["Delivery", "Takeaway", "Dine-In"]
            .map(
              (type) =>
                `<button type="button" class="order-type-tab ${c.orderType === type ? "active" : ""}" data-order-type="${type}">${type}</button>`
            )
            .join("")}
        </div>
        <div class="form-group">
          <label class="form-label" for="custName">Your Name *</label>
          <input class="form-input" id="custName" type="text" placeholder="Enter your name" value="${escapeHtml(c.name)}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="custPhone">Mobile Number *</label>
          <input class="form-input" id="custPhone" type="tel" required placeholder="10-digit mobile number" value="${escapeHtml(c.phone)}" />
        </div>
        ${addressField}
        <div class="form-group" style="margin-bottom:4px;">
          <label class="form-label" for="custInstructions">Special Instructions (Optional)</label>
          <textarea class="form-textarea" id="custInstructions" placeholder="e.g. Extra green chutney, less spicy, combo drink choice...">${escapeHtml(c.instructions)}</textarea>
        </div>
        <button type="button" class="wa-preview-toggle" id="waPreviewToggle">
          ${state.previewOpen ? "Hide" : "Preview"} WhatsApp message
        </button>
        <pre class="wa-preview-box ${state.previewOpen ? "open" : ""}" id="waPreviewBox">${escapeHtml(previewMsg)}</pre>
      </div>
    `;

    const mrpSuffix = hasMrp ? " + MRP" : "";
    const subtotalDisplay = `${formatINR(subtotal)}${mrpSuffix}`;
    const grandTotalDisplay = `${formatINR(grandTotal)}${mrpSuffix}`;
    const isDeliveryOrder = state.customer.orderType === "Delivery";
    const hasDeliveryFee = isDeliveryOrder && deliveryFee > 0;
    const deliveryNoticeHtml = hasDeliveryFee
      ? `<div class="delivery-min-alert" role="status">
           <span>🛵 A <strong>${formatINR(baseDeliveryFee)} delivery fee</strong> applies on orders below <strong>${formatINR(minDelivery)}</strong> (excl. GST). Add <strong>${formatINR(deliveryShortfall)}</strong> more for <strong>FREE delivery</strong>, or switch to Takeaway.</span>
           <button type="button" class="switch-takeaway-btn" id="switchTakeawayBtn">Switch to Takeaway</button>
         </div>`
      : isDeliveryOrder
        ? `<div class="delivery-min-ok">✓ FREE Delivery unlocked! (${formatINR(minDelivery)}+ before GST)</div>`
        : "";
    const deliveryFeeRowHtml = isDeliveryOrder
      ? `<div class="bill-row">
           <span>Delivery Fee</span>
           <span>${deliveryFee > 0 ? formatINR(deliveryFee) : "Free"}</span>
         </div>`
      : "";

    els.drawerFooter.innerHTML = `
      ${deliveryNoticeHtml}
      <div class="bill-row">
        <span>Items Subtotal (${count})</span>
        <span>${subtotalDisplay}</span>
      </div>
      <div class="bill-row">
        <span>GST (5%)</span>
        <span>${formatINR(gst)}</span>
      </div>
      ${deliveryFeeRowHtml}
      <div class="bill-row total">
        <span>Grand Total</span>
        <span>${grandTotalDisplay}</span>
      </div>
      <p class="bill-note">${escapeHtml(RESTAURANT_CONFIG.taxNote)}${hasMrp ? " MRP items excluded from GST calculation." : ""}</p>
      <div class="confirm-call-note">
        📞 Please call <a href="tel:+91${escapeHtml(RESTAURANT_CONFIG.displayPhone.replace(/\D/g, ""))}"><strong>${escapeHtml(RESTAURANT_CONFIG.displayPhone)}</strong></a> after ordering to confirm your order.
      </div>
      <div class="drawer-cta-stack">
        <button type="button" class="btn-whatsapp" id="sendWaBtn">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.47 0 .11 5.36.11 11.95c0 2.1.55 4.16 1.6 5.97L0 24l6.26-1.64a11.93 11.93 0 0 0 5.8 1.48h.01c6.59 0 11.95-5.36 11.95-11.95 0-3.19-1.24-6.19-3.5-8.41ZM12.06 21.8h-.01a9.87 9.87 0 0 1-5.04-1.38l-.36-.21-3.71.97.99-3.62-.24-.37a9.84 9.84 0 0 1-1.51-5.24c0-5.45 4.44-9.89 9.9-9.89 2.64 0 5.12 1.03 6.99 2.9a9.83 9.83 0 0 1 2.89 7c0 5.45-4.44 9.84-9.9 9.84Zm5.43-7.41c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.22 3.08.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.19 1.87.12.57-.08 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35Z"/>
          </svg>
          Send Order on WhatsApp (${RESTAURANT_CONFIG.displayPhone})
        </button>
        <button type="button" class="copy-order-btn" id="copyOrderBtn">Copy Order Summary</button>
      </div>
    `;

    // Wire form bindings inside drawer
    bindDrawerEvents();
  }

  function bindDrawerEvents() {
    const syncField = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", () => {
        state.customer[key] = el.value;
        saveJson(DETAILS_STORAGE_KEY, state.customer);
        const box = document.getElementById("waPreviewBox");
        if (box) box.textContent = buildWhatsAppOrderMessage();
      });
    };

    syncField("custName", "name");
    syncField("custPhone", "phone");
    syncField("custAddress", "address");
    syncField("custTable", "tableNo");
    syncField("custInstructions", "instructions");

    els.drawerBody.querySelectorAll("[data-order-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.customer.orderType = btn.dataset.orderType;
        saveJson(DETAILS_STORAGE_KEY, state.customer);
        updateCartIndicators();
        renderCartDrawer();
      });
    });

    document.getElementById("waPreviewToggle")?.addEventListener("click", () => {
      state.previewOpen = !state.previewOpen;
      const box = document.getElementById("waPreviewBox");
      const btn = document.getElementById("waPreviewToggle");
      if (box) box.classList.toggle("open", state.previewOpen);
      if (btn) btn.textContent = `${state.previewOpen ? "Hide" : "Preview"} WhatsApp message`;
    });

    document.getElementById("shareLocationBtn")?.addEventListener("click", () => {
      if (!navigator.geolocation) {
        showToast("Location sharing is not supported in this browser");
        return;
      }
      const btn = document.getElementById("shareLocationBtn");
      const label = document.getElementById("shareLocationLabel");
      if (btn) btn.disabled = true;
      if (label) label.textContent = "Getting your location...";

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          const mapsLink = `https://www.google.com/maps?q=${lat},${lng}`;
          state.customer.location = {
            lat,
            lng,
            mapsLink,
            accuracy: Math.round(pos.coords.accuracy || 0),
          };
          saveJson(DETAILS_STORAGE_KEY, state.customer);
          renderCartDrawer();
          showToast("Current location attached to your order!");
        },
        (err) => {
          if (btn) btn.disabled = false;
          if (label) label.textContent = "Share My Current Location";
          if (err && err.code === 1) {
            showToast("Location permission denied — please allow access or type address");
          } else if (err && err.code === 3) {
            showToast("Location request timed out — please try again");
          } else {
            showToast("Unable to fetch location — please enter address manually");
          }
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
      );
    });

    document.getElementById("removeLocationBtn")?.addEventListener("click", () => {
      state.customer.location = null;
      saveJson(DETAILS_STORAGE_KEY, state.customer);
      renderCartDrawer();
      showToast("Location pin removed");
    });

    document.getElementById("switchTakeawayBtn")?.addEventListener("click", () => {
      state.customer.orderType = "Takeaway";
      saveJson(DETAILS_STORAGE_KEY, state.customer);
      updateCartIndicators();
      renderCartDrawer();
      showToast("Switched to Takeaway order");
    });

    document.getElementById("sendWaBtn")?.addEventListener("click", sendOrderToWhatsApp);
    document.getElementById("copyOrderBtn")?.addEventListener("click", copyOrderMessage);
  }

  function syncQuickFilterUI() {
    els.quickFilters.querySelectorAll(".filter-pill").forEach((pill) => {
      pill.classList.toggle("active", pill.dataset.filter === state.quickFilter);
    });
  }

  // ---------------- Event Wiring ----------------
  function initEvents() {
    // Open / close cart drawer
    document.getElementById("headerCartBtn")?.addEventListener("click", openCartDrawer);
    els.mobileCartBar?.addEventListener("click", openCartDrawer);
    document.getElementById("closeDrawerBtn")?.addEventListener("click", closeCartDrawer);
    els.drawerBackdrop?.addEventListener("click", closeCartDrawer);
    els.clearCartBtn?.addEventListener("click", clearCart);

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeCartDrawer();
    });

    // Category rail click
    els.categoryRail.addEventListener("click", (e) => {
      const chip = e.target.closest(".cat-chip");
      if (!chip) return;
      state.selectedCategory = chip.dataset.cat;
      renderCategoryRail();
      renderMenu();
      document.getElementById("menu")?.scrollIntoView({ behavior: "smooth" });
    });

    // Quick filter pills
    els.quickFilters.addEventListener("click", (e) => {
      const pill = e.target.closest(".filter-pill");
      if (!pill) return;
      state.quickFilter = pill.dataset.filter;
      syncQuickFilterUI();
      renderMenu();
    });

    // Live search
    els.searchInput.addEventListener("input", (e) => {
      state.searchQuery = e.target.value.trim();
      els.searchClear.classList.toggle("visible", state.searchQuery.length > 0);
      renderMenu();
    });

    els.searchClear.addEventListener("click", () => {
      state.searchQuery = "";
      els.searchInput.value = "";
      els.searchClear.classList.remove("visible");
      els.searchInput.focus();
      renderMenu();
    });

    // Menu container delegation (add, variant toggle, stepper)
    els.menuContainer.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const action = btn.dataset.action;

      if (action === "variant") {
        state.selectedVariants[btn.dataset.id] = btn.dataset.variant;
        renderMenu();
      } else if (action === "add") {
        addToCart(btn.dataset.id);
      } else if (action === "inc") {
        updateCartQty(btn.dataset.key, 1);
      } else if (action === "dec") {
        updateCartQty(btn.dataset.key, -1);
      }
    });

    // Cart drawer item quantity delegation
    els.drawerBody.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      if (btn.dataset.action === "inc") updateCartQty(btn.dataset.key, 1);
      if (btn.dataset.action === "dec") updateCartQty(btn.dataset.key, -1);
    });

    // Header / jump links to a specific category (e.g. Gym Food)
    document.querySelectorAll("[data-jump-link]").forEach((link) => {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        state.selectedCategory = link.dataset.jumpLink;
        state.quickFilter = "all";
        state.searchQuery = "";
        els.searchInput.value = "";
        els.searchClear.classList.remove("visible");
        syncQuickFilterUI();
        renderCategoryRail();
        renderMenu();
        document.getElementById("menu")?.scrollIntoView({ behavior: "smooth" });
      });
    });

    // Visual showcase highlight cards jump to category
    document.querySelectorAll(".highlight-card[data-jump]").forEach((card) => {
      card.addEventListener("click", () => {
        state.selectedCategory = card.dataset.jump;
        state.quickFilter = "all";
        state.searchQuery = "";
        els.searchInput.value = "";
        els.searchClear.classList.remove("visible");
        syncQuickFilterUI();
        renderCategoryRail();
        renderMenu();
        document.getElementById("menu")?.scrollIntoView({ behavior: "smooth" });
      });
    });

    // Party Booking WhatsApp Inquiry Form
    els.partyForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = document.getElementById("partyName").value.trim();
      const phone = document.getElementById("partyPhone").value.trim();
      const occasion = document.getElementById("partyOccasion").value;
      const guests = document.getElementById("partyGuests").value.trim();
      const date = document.getElementById("partyDate").value;
      const notes = document.getElementById("partyNotes").value.trim();

      const lines = [
        `🎉 *PARTY / EVENT BOOKING INQUIRY*`,
        `Restaurant: *${RESTAURANT_CONFIG.brandName} ${RESTAURANT_CONFIG.brandSubtitle} (by ${RESTAURANT_CONFIG.parentBrand})*`,
        `--------------------------------`,
        `👤 *Name:* ${name}`,
        `📞 *Phone:* ${phone}`,
        `🎊 *Occasion:* ${occasion}`,
        guests ? `👥 *Expected Guests:* ${guests}` : null,
        date ? `📅 *Preferred Date:* ${date}` : null,
        notes ? `📝 *Notes:* ${notes}` : null,
        `--------------------------------`,
        `Please share availability & package details. Thank you!`,
      ].filter(Boolean);

      const url = `https://wa.me/${RESTAURANT_CONFIG.whatsappNumber}?text=${encodeURIComponent(lines.join("\n"))}`;
      window.open(url, "_blank", "noopener,noreferrer");
      showToast("Opening WhatsApp for party inquiry!");
    });
  }

  // ---------------- Boot ----------------
  renderCategoryRail();
  renderMenu();
  updateCartIndicators();
  initEvents();
})();
