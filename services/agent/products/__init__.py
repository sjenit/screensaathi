"""Product packs: one sub-package per customer product ScreenSaathi supports.

The core agent (app/) loads every package here at startup (app/product.py: load_packs) and
picks one per call by the product name the extension sends. See products/README.md.
"""
