/*
  Static image imports (`import pic from "./pic.webp"`) need Next's image module types. They normally arrive through
  next-env.d.ts, which this repo gitignores — so CI's clean checkout had none and the typecheck failed on the welcome
  notebook's pictures (2026-12-12). Referenced here, in a committed file, they are there on every checkout.
*/
/// <reference types="next/image-types/global" />
