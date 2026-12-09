import { SetMetadata } from '@nestjs/common';

export const REQUIRE_NAME_KEY = 'requireName';

/** §NOMBRE-APELLIDO: la ruta exige nombre y apellidos válidos en la cuenta (422 NAME_REQUIRED). Lo aplica `NameRequiredGuard`. */
export const RequireName = () => SetMetadata(REQUIRE_NAME_KEY, true);
