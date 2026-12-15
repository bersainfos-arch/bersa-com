/**
 * Conversions déterministes d'unités et de devises pour BERSA AI.
 */
type Unit = { factor: number; aliases: string[]; label: string };
const UNITS: Record<string, Unit> = {
 km:{factor:1000,aliases:["km","kilomètre","kilomètres"],label:"km"},m:{factor:1,aliases:["m","mètre","mètres"],label:"m"},
 cm:{factor:.01,aliases:["cm","centimètre","centimètres"],label:"cm"},mm:{factor:.001,aliases:["mm","millimètre","millimètres"],label:"mm"},
 mile:{factor:1609.344,aliases:["mile","miles","mi"],label:"mi"},ft:{factor:.3048,aliases:["ft","pied","pieds","feet"],label:"ft"},in:{factor:.0254,aliases:["in","pouce","pouces","inch","inches"],label:"in"},
 kg:{factor:1,aliases:["kg","kilogramme","kilogrammes"],label:"kg"},g:{factor:.001,aliases:["g","gramme","grammes"],label:"g"},mg:{factor:.000001,aliases:["mg","milligramme","milligrammes"],label:"mg"},lb:{factor:.45359237,aliases:["lb","lbs","livre","livres"],label:"lb"},oz:{factor:.028349523125,aliases:["oz","once","onces"],label:"oz"},
 L:{factor:1,aliases:["l","litre","litres","liter","liters"],label:"L"},mL:{factor:.001,aliases:["ml","millilitre","millilitres"],label:"mL"},m3:{factor:1000,aliases:["m3","m³","mètre cube","mètres cubes"],label:"m³"},gal:{factor:3.785411784,aliases:["gal","gallon","gallons"],label:"gal US"},
 "km/h":{factor:1/3.6,aliases:["km/h","kmh","kilomètre par heure","kilomètres par heure"],label:"km/h"},"m/s":{factor:1,aliases:["m/s","mps","mètre par seconde","mètres par seconde"],label:"m/s"},mph:{factor:.44704,aliases:["mph","mile par heure","miles par heure"],label:"mph"},
 ha:{factor:10000,aliases:["ha","hectare","hectares"],label:"ha"},km2:{factor:1000000,aliases:["km2","km²","kilomètre carré","kilomètres carrés"],label:"km²"},m2:{factor:1,aliases:["m2","m²","mètre carré","mètres carrés"],label:"m²"}
};
const norm=(s:string)=>s.toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim();
const fmt=(n:number)=>new Intl.NumberFormat("fr-FR",{maximumFractionDigits:8}).format(n);
export function convertExplicitUnits(prompt:string):string|null {
 const m=prompt.trim().match(/^(?:(?:convertis|convertir|conversion|combien\s+font)\s+)?(-?\d+(?:[.,]\d+)?)\s*([\p{L}°³²/]+)\s+(?:en|vers|to)\s+([\p{L}°³²/]+)\s*\??$/iu);
 if(!m)return null;
 const value=Number(m[1]!.replace(",","."));
 if(!Number.isFinite(value))return null;
 const from=m[2]!,to=m[3]!,f=norm(from),t=norm(to);
 const fc=["c","°c","celsius"].includes(f),ff=["f","°f","fahrenheit"].includes(f),fk=["k","kelvin"].includes(f);
 const tc=["c","°c","celsius"].includes(t),tf=["f","°f","fahrenheit"].includes(t),tk=["k","kelvin"].includes(t);
 if((fc||ff||fk)&&(tc||tf||tk)){
  const c=fc?value:ff?(value-32)*5/9:value-273.15;
  const result=tc?c:tf?c*9/5+32:c+273.15;
  return "Conversion effectuée\n\n"+fmt(value)+" "+from+" = "+fmt(result)+" "+to;
 }
 const src=Object.entries(UNITS).find(([,u])=>u.aliases.some(a=>norm(a)===f));
 const dst=Object.entries(UNITS).find(([,u])=>u.aliases.some(a=>norm(a)===t));
 if(!src||!dst)return null;
 const groups=[["km","m","cm","mm","mile","ft","in"],["kg","g","mg","lb","oz"],["L","mL","m3","gal"],["km/h","m/s","mph"],["ha","km2","m2"]];
 if(!groups.some(g=>g.includes(src[0])&&g.includes(dst[0])))return null;
 return "Conversion effectuée\n\n"+fmt(value)+" "+src[1].label+" = "+fmt(value*src[1].factor/dst[1].factor)+" "+dst[1].label;
}
export async function convertExplicitCurrency(prompt:string,signal?:AbortSignal):Promise<string|null>{
 const m=prompt.trim().match(/^(?:(?:convertis|convertir|conversion|combien\s+font)\s+)?([\d\s.,]+)\s*(USD|CDF|EUR|GBP|CAD|CHF|JPY|CNY|ZAR|KES|UGX|RWF|XAF|XOF)\s+(?:en|vers|to)\s+(USD|CDF|EUR|GBP|CAD|CHF|JPY|CNY|ZAR|KES|UGX|RWF|XAF|XOF)\s*\??$/i);
 if(!m)return null;
 const amount=Number(m[1]!.replace(/\s/g,"").replace(",","."));
 const from=m[2]!.toUpperCase(),to=m[3]!.toUpperCase();
 if(!Number.isFinite(amount)||amount<0||amount>1e15)return "Montant invalide.";
 if(from===to)return fmt(amount)+" "+from+" = "+fmt(amount)+" "+to;
 const response=await fetch("/api/bersa-ai/currency?from="+from+"&to="+to,{...(signal ? {signal} : {}),headers:{accept:"application/json"}});
 if(!response.ok)throw new Error("Le taux de change est momentanément indisponible.");
 const data=await response.json() as {rate?:number;date?:string;source?:string};
 if(!Number.isFinite(data.rate)||!data.rate)throw new Error("Taux de change non disponible pour ces devises.");
 return "Conversion indicative au taux de référence du "+(data.date||"dernier relevé disponible")+"\n\n"+fmt(amount)+" "+from+" = "+fmt(amount*data.rate)+" "+to+"\n\nTaux : 1 "+from+" = "+fmt(data.rate)+" "+to+". Source : "+(data.source||"service public de taux de change")+".";
}
