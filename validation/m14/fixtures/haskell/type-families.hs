-- Fixture: Data.TypeFamilies — HS-G3 (type/data families), closed 2026-11-28.
--
-- The spec carried this class as an open gap with a measured population (cabal: type_family 3,
-- data_family 2, type_instance 4). The rules pinned here:
--   1. a `type family` / `data family` DECLARATION is a Type symbol (it is annotatable);
--   2. its KIND/result and any type it names are `uses` edges from the family;
--   3. a `type instance` / `data instance` is an EQUATION, not a declaration of its own name:
--      the types it writes are `uses` edges from the family;
--   4. a `data instance` DECLARES CONSTRUCTORS, published under the family as owner;
--   5. a family is not a class: no `implements` and no `extends` edge is produced.

module Data.TypeFamilies
  ( Payload
  , Size
  , Slot(..)
  ) where

type family Payload a :: Type

type family Size a where
  Size Int = Int

data family Slot a

type instance Payload Int = Bool

type instance Size Int = Int

data instance Slot Int = SlotInt Int

class Sized a where
  measure :: a -> Int
