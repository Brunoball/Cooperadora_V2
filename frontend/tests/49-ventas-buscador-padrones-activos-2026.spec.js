/**
 * El buscador de Nueva venta incluye los tres padrones sin exigir una venta previa.
 * Las pruebas de escritura generan solamente entidades PW E2E (cleanup global).
 */
"use strict";
const { test, expect } = require("./helpers/playwright.helper");
const { token } = require("./helpers/auth.helper");
const { ok } = require("./helpers/api.helper");
const { createStudent } = require("./helpers/entities.helper");
const { suffix, testDni } = require("./helpers/data.helper");
const { loadTestEnv } = require("./helpers/env.helper");
const env = loadTestEnv();

const buscar = (request, value) => ok(request, "ventas_personas_buscar", {
  token: token(), query: { buscar: value },
});
const coincidentesDni = (items, dni) => (items || []).filter((item) => String(item.dni) === String(dni));

// Solo lectura: ejecutable también contra producción sin modificar datos.
test("Docentes activos del padrón son buscables por DNI, aunque no estén dados de alta en Ventas", async ({ request }) => {
  const catalog = await ok(request, "configuracion_obtener", { token: token() });
  const teachers = (catalog.listas?.docentes || []).filter((d) => Number(d.activo) === 1 && /^\d{6,12}$/.test(String(d.dni || "")));
  test.skip(!teachers.length, "No hay docentes activos con DNI en este entorno.");
  for (const teacher of teachers.slice(0, 3)) {
    const response = await buscar(request, teacher.dni);
    const matches = coincidentesDni(response.items, teacher.dni);
    expect(matches, `El DNI ${teacher.dni} debe figurar una sola vez`).toHaveLength(1);
    expect(["docente", "alumno"]).toContain(matches[0].origen);
  }
});

test("Los docentes activos Quaranta y Neira aparecen cuando están en el padrón", async ({ request }) => {
  const catalog = await ok(request, "configuracion_obtener", { token: token() });
  const targets = (catalog.listas?.docentes || []).filter((d) =>
    Number(d.activo) === 1 && ["26972913", "34469204"].includes(String(d.dni || "")));
  test.skip(!targets.length, "Los dos docentes del incidente no están en el padrón de esta base.");
  for (const docente of targets) {
    const response = await buscar(request, docente.dni);
    const matches = coincidentesDni(response.items, docente.dni);
    expect(matches, `Falta docente ${docente.nombre} (${docente.dni})`).toHaveLength(1);
    expect(matches[0].nombre_apellido.toUpperCase()).toContain(String(docente.nombre).split(",")[0].toUpperCase());
  }
});

test("Docente sin venta previa, alumno activo y tercero aparecen sin duplicados; docente inactivo se oculta", async ({ request }) => {
  test.skip(!env.isLocal && !env.allowRemoteWrites, "Solo en entorno de escritura E2E autorizada.");
  const marker = suffix();
  const teacherDni = testDni();
  const teacherName = `PW E2E DOCENTE ${marker}`;
  const createdTeacher = await ok(request, "configuracion_lista_guardar", {
    token: token(), method: "POST", data: {
      lista: "docentes", nombre: teacherName, dni: teacherDni, email: "", activo: true,
    },
  });
  const teacherId = createdTeacher.item.id;
  const first = coincidentesDni((await buscar(request, teacherDni)).items, teacherDni);
  expect(first).toHaveLength(1);
  expect(first[0].origen).toBe("docente");
  expect(first[0].id_persona).toBeNull();
  expect(first[0].nombre_apellido).toBe(teacherName);

  const byName = await buscar(request, `${marker} DOCENTE`);
  expect(coincidentesDni(byName.items, teacherDni)).toHaveLength(1);

  const saved = await ok(request, "ventas_persona_guardar", {
    token: token(), method: "POST", data: { dni: teacherDni, nombre_apellido: `PW E2E VTA PERSONA ${marker} DOCENTE` },
  });
  const linked = coincidentesDni((await buscar(request, teacherDni)).items, teacherDni);
  expect(linked).toHaveLength(1);
  expect(linked[0].origen).toBe("docente");
  expect(Number(linked[0].id_persona)).toBe(Number(saved.id_persona));
  expect(linked[0].nombre_apellido).toBe(teacherName);

  const studentDni = testDni();
  const student = await createStudent(request, token(), { marker, dni: studentDni });
  const studentMatches = coincidentesDni((await buscar(request, studentDni)).items, studentDni);
  expect(studentMatches).toHaveLength(1);
  expect(studentMatches[0].origen).toBe("alumno");
  expect(Number(studentMatches[0].id_alumno)).toBe(Number(student.id_alumno));

  const thirdDni = testDni();
  const third = await ok(request, "ventas_persona_guardar", {
    token: token(), method: "POST", data: { dni: thirdDni, nombre_apellido: `PW E2E VTA PERSONA ${marker} TERCERO` },
  });
  const thirdMatches = coincidentesDni((await buscar(request, thirdDni)).items, thirdDni);
  expect(thirdMatches).toHaveLength(1);
  expect(Number(thirdMatches[0].id_persona)).toBe(Number(third.id_persona));
  expect(thirdMatches[0].origen).toBe("manual");

  await ok(request, "configuracion_lista_guardar", {
    token: token(), method: "POST", data: {
      lista: "docentes", id: teacherId, nombre: teacherName,
      dni: teacherDni, email: "", activo: false, motivo: "PW E2E PRUEBA INACTIVACIÓN",
    },
  });
  expect(coincidentesDni((await buscar(request, teacherDni)).items, teacherDni)).toHaveLength(0);
});
