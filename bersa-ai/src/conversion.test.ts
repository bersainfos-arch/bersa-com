import {describe,expect,it} from "vitest";
import {convertExplicitUnits} from "./conversion";
describe("BERSA AI unit conversions",()=>{
 it("converts common units",()=>{
  expect(convertExplicitUnits("Convertis 5 km en m")).toContain("5 000 m");
  expect(convertExplicitUnits("250 g en kg")).toContain("0,25 kg");
  expect(convertExplicitUnits("2 litres en ml")).toContain("2 000 mL");
  expect(convertExplicitUnits("100 km/h en mph")).toContain("62,137");
 });
 it("converts temperatures",()=>{
  expect(convertExplicitUnits("Convertis 0 °C en °F")).toContain("32 °F");
  expect(convertExplicitUnits("100 Fahrenheit en Celsius")).toContain("37,777");
 });
 it("rejects incompatible and unknown units",()=>{
  expect(convertExplicitUnits("5 kg en km")).toBeNull();
  expect(convertExplicitUnits("Explique les kilomètres")).toBeNull();
 });
});
