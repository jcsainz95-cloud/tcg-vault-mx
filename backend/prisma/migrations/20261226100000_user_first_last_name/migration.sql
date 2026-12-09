-- §NOMBRE-APELLIDO: solo aditiva (2 columnas NULL). Reversible: ALTER TABLE "User" DROP COLUMN "firstName", DROP COLUMN "lastName".
ALTER TABLE "User" ADD COLUMN "firstName" TEXT, ADD COLUMN "lastName" TEXT;
