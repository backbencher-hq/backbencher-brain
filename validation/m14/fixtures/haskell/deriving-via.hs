-- Fixture: Data.DerivingVia — HS-G9 (deriving via), closed 2026-11-28.
--
-- `deriving (Eq, Show) via Int` obtains the instances THROUGH the carrier type Int. The pin:
--   1. one `implements` edge per derived CLASS (the existing deriving rule);
--   2. one `uses` edge for the CARRIER — a type the declaration depends on;
--   3. no `extends` (a carrier is not a superclass) and no `implements` edge to the carrier
--      (the class is Eq, not Int).
module Data.DerivingVia
  ( Meters(..)
  ) where

newtype Meters = Meters Int
  deriving (Eq, Show) via Int
