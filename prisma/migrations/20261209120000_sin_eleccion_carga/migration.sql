-- La pantalla de carga alterna sus animaciones: ya no se elige una por centro.
ALTER TABLE "Organization" DROP COLUMN IF EXISTS "loader";
