module Foreign.Export
  ( sayHi
  , sayBye
  ) where

-- The header exports sayHi/sayBye; `sayHello` is exported ONLY through the foreign declaration,
-- which is what the C consumer sees — the row this fixture exists to pin.
foreign export ccall sayHi :: IO ()

foreign export ccall "say_bye" sayBye :: IO ()

foreign export ccall sayHello :: IO ()

sayHi :: IO ()
sayHi = pure ()

sayBye :: IO ()
sayBye = pure ()

sayHello :: IO ()
sayHello = pure ()
