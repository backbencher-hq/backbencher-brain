module Data.TypeUses
  ( Widget (..)
  , mkWidget
  , widgetSize
  , Gizmo (..)
  , renderWidget
  ) where

import Control.Monad.Except (MonadError)
import Data.Map (Map)

-- A plain signature names the types it talks about.
widgetSize :: Widget -> Int
widgetSize = size

-- A CONTEXT-carrying signature: `Monad m => …` puts the type expression in a `context` node and no
-- `function` child exists. Every such signature published no type dependency before HSA12.
renderWidget :: Monad m => Widget -> m String
renderWidget _ = pure ""

-- A record field's type is a dependency of the FIELD (`parts :: Map String Int`).
data Widget = Widget
  { size :: Int
  , parts :: Map String Int
  }

-- A GADT constructor is a signature: `MkGizmo :: Int -> Gizmo Int` names Int and Gizmo.
data Gizmo a where
  MkGizmo :: Int -> Gizmo Int

-- Record construction instantiates; the field names are references to the selectors.
mkWidget :: Int -> Widget
mkWidget n = Widget { size = n, parts = mempty }

-- Selector application is a call (`size w`), and a field update names the selector too.
bump :: Widget -> Widget
bump w = w { size = size w + 1 }

-- An operator section applies the operator; a view pattern applies the function.
applyBoth :: Maybe Int -> Int
applyBoth m = maybe 0 (`bumpConst` m) [1]
  where
    bumpConst :: Int -> Maybe Int -> Int
    bumpConst x _ = x

viewIt :: Widget -> Int
viewIt (size -> n) = n

-- A multi-parameter instance: the head's OTHER type argument is a dependency of the target.
class Two a b where
  pair :: a -> b -> Int

instance Two Int Maybe where
  pair _ _ = 0

-- A deriving clause's class ARGUMENT is a type the declaration depends on.
newtype AppError = AppError String

newtype Fail a = Fail a
  deriving newtype (MonadError AppError)
