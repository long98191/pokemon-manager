"""Archive published M-A Season 1 doubles stat spreads, preserving omitted mass."""
import csv, hashlib, json, re, time
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from urllib.request import Request, urlopen
from bs4 import BeautifulSoup, Tag

BASE = "https://www.pokemon-zone.com/champions/ranked-seasons/ssn1_rd177501714634kytugu/"
OUT = Path("data/competitive/reg-ma")
STATS = ["hp","atk","def","spa","spd","spe"]
rank_re = re.compile(r"#\s*(\d+)\s*use\b", re.I)
percent_re = re.compile(r"(\d+(?:\.\d+)?)\s*%")
def clean(t):
    return " ".join(t.split())
def download(url):
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers={"User-Agent":"PokemonManagerResearch/1.0 (public ranked stat tables)","Accept":"text/html"}), timeout=30) as response:
                return response.read()
        except Exception as e:
            print("Fetch",url,attempt,str(e),flush=True)
            if attempt==2: raise
            time.sleep(2**attempt)
def extract_page(raw, page, url):
    soup=BeautifulSoup(raw,"html.parser")
    expected=list(range((page-1)*20+1,min(page*20,213)+1))
    # Rank labels and headings are scoped to one Pokémon card. Find the smallest
    # ancestor containing the stat header and exactly one rank label.
    heads=[t for t in soup.find_all(["h1","h2","h3","h4","h5","h6","div","span","p"]) if clean(t.get_text(" ",strip=True))=="Stat Points"]
    heads=[t for t in heads if not any(clean(c.get_text(" ",strip=True))=="Stat Points" for c in t.find_all(recursive=False))]
    results={}
    for head in heads:
        card=None
        for parent in head.parents:
            if not isinstance(parent,Tag): continue
            ranks=rank_re.findall(clean(parent.get_text(" ",strip=True)))
            if len(ranks)==1:
                card=parent
                break
            if len(ranks)>1: break
        if card is None:
            raise ValueError(f"Page {page}: stat heading without unique rank")
        rank=int(rank_re.search(clean(card.get_text(" ",strip=True))).group(1))
        if rank not in expected or rank in results: raise ValueError(f"Page {page}: unexpected/duplicate rank {rank}")
        # The rank's card starts with Pokémon name (image alt and/or heading).
        # Locate the rank label, then the first named image before the moves.
        rank_tags=[t for t in card.find_all(True) if rank_re.fullmatch(clean(t.get_text(" ",strip=True)))]
        name=None
        if rank_tags:
            marker=rank_tags[-1]
            for t in marker.next_elements:
                if t is head: break
                if isinstance(t,Tag) and t.name=="img" and t.get("alt"):
                    name=clean(t["alt"]);break
        if not name:
            image=next((i for i in card.find_all("img") if i.get("alt")),None)
            if image: name=clean(image["alt"])
        if not name: raise ValueError(f"No Pokémon name at rank {rank}")
        name=re.sub(r"^Image:\s*","",name)
        rows=[]
        tables=card.find_all("table")
        for table in tables:
            headers=[clean(c.get_text(" ",strip=True)).lower() for c in table.find_all("th")]
            if headers!=["use",*STATS]: continue
            for tr in table.find_all("tr"):
                cells=[clean(c.get_text(" ",strip=True)) for c in tr.find_all("td",recursive=False)]
                if not cells: continue
                if len(cells)!=7 or not percent_re.fullmatch(cells[0]): raise ValueError(f"Unexpected stat row {rank}: {cells}")
                p=Decimal(percent_re.fullmatch(cells[0]).group(1))
                vals=[0 if v in ("·","0","–","—","-") else int(v) for v in cells[1:]]
                if any(not 0<=v<=32 for v in vals) or sum(vals)>66 or not 0<=p<=100:
                    raise ValueError(f"Invalid stat row {rank}: {cells}")
                rows.append({"usagePct":float(p),"usagePctText":cells[0],"sp":dict(zip(STATS,vals))})
        if not rows or len(rows)>10: raise ValueError(f"Unexpected spread count {rank}: {len(rows)}; tables {len(tables)}")
        if len({tuple(r["sp"].values()) for r in rows})!=len(rows): raise ValueError(f"Duplicate spreads at rank {rank}")
        mass=sum(Decimal(r["usagePctText"].rstrip("%")) for r in rows)
        if mass>Decimal(100)+Decimal("0.05")*len(rows): raise ValueError(f"Excess probability at rank {rank}: {mass}")
        marginal=[Decimal(0)]*33
        for row in rows: marginal[row["sp"]["spe"]]+=Decimal(row["usagePctText"].rstrip("%"))
        results[rank]={"rank":rank,"name":name,"page":page,"sourceUrl":url,"spreads":rows,
            "listedMassPct":float(mass),"unlistedMassPctApprox":float(max(Decimal(0),100-mass)),
            "roundingTolerancePct":float(Decimal("0.05")*len(rows)),
            "speedListedMassPct":[float(x) for x in marginal]}
    if sorted(results)!=expected:
        print("Page diagnostic:",page,"heads",len(heads),"ranks",sorted(results),"tables",len(soup.find_all("table")),flush=True)
        raise ValueError(f"Page {page}: incomplete rank coverage")
    return [results[i] for i in expected]

def main():
    OUT.mkdir(parents=True,exist_ok=True)
    records=[]; pages=[]
    for page in range(1,12):
        url=BASE+f"?page={page}"
        raw=download(url)
        # Require the correct season and pagination, not a fallback page.
        soup=BeautifulSoup(raw,"html.parser")
        if "Season 1" not in soup.get_text(" ",strip=True) or "M-A" not in soup.get_text(" ",strip=True):
            raise ValueError(f"Unexpected season on page {page}")
        rec=extract_page(raw,page,url)
        records.extend(rec);pages.append({"page":page,"url":url,"sha256":hashlib.sha256(raw).hexdigest(),"count":len(rec)})
        print("Verified page",page,len(rec),rec[0]["name"],rec[-1]["name"],flush=True)
        time.sleep(1)
    assert [r["rank"] for r in records]==list(range(1,214))
    assert len({r["name"] for r in records})==213,"Nonunique display names: inspect forms"
    data={"schema":"ladder-spreads-v1","source":BASE,"season":"Season 1 — Doubles","regulation":"M-A","sourceUpdated":"2026-05-13",
          "retrievedAt":datetime.now(timezone.utc).isoformat(),"statOrder":STATS,"coverage":"Published top spreads only; percentages rounded; no nature/item association or sample counts assumed",
          "pages":pages,"pokemon":records}
    (OUT/"ladder-season1-spreads.json").write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    with (OUT/"ladder-season1-spreads.csv").open("w",encoding="utf-8",newline="") as f:
        w=csv.writer(f);w.writerow(["rank","name","page","usage_pct",*STATS])
        for r in records:
            for row in r["spreads"]:w.writerow([r["rank"],r["name"],r["page"],row["usagePct"],*[row["sp"][s] for s in STATS]])
    print(json.dumps({"pokemon":len(records),"spreads":sum(len(r["spreads"]) for r in records),
        "listedMassMeanPct":sum(r["listedMassPct"] for r in records)/len(records),
        "examples":records[:3]},ensure_ascii=False),flush=True)
if __name__=="__main__":main()
