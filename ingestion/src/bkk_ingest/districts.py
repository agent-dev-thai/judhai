"""The 50 districts of Bangkok: one slug each, however a page, a URL or a model spells the name.

The slugs are the ones the web app uses (apps/web/src/lib/demo-cases.ts); a document's `district` must be
one of them or search by district misses it. Before this table existed the classifier was free to
romanise, and the index held "huaikhwang", "huai-khwang" and "huaykhwang" for one district.
"""

import re
from typing import Any
from urllib.parse import urlsplit

from bkk_core.trust import host_of

DISTRICTS: dict[str, str] = {
    "phranakhon": "พระนคร",
    "dusit": "ดุสิต",
    "nongchok": "หนองจอก",
    "bangrak": "บางรัก",
    "bangkhen": "บางเขน",
    "bangkapi": "บางกะปิ",
    "pathumwan": "ปทุมวัน",
    "pomprapsattruphai": "ป้อมปราบศัตรูพ่าย",
    "phrakhanong": "พระโขนง",
    "minburi": "มีนบุรี",
    "latkrabang": "ลาดกระบัง",
    "yannawa": "ยานนาวา",
    "samphanthawong": "สัมพันธวงศ์",
    "phayathai": "พญาไท",
    "thonburi": "ธนบุรี",
    "bangkokyai": "บางกอกใหญ่",
    "huaikhwang": "ห้วยขวาง",
    "khlongsan": "คลองสาน",
    "talingchan": "ตลิ่งชัน",
    "bangkoknoi": "บางกอกน้อย",
    "bangkhunthian": "บางขุนเทียน",
    "phasicharoen": "ภาษีเจริญ",
    "nongkhaem": "หนองแขม",
    "ratburana": "ราษฎร์บูรณะ",
    "bangphlat": "บางพลัด",
    "dindaeng": "ดินแดง",
    "buengkum": "บึงกุ่ม",
    "sathon": "สาทร",
    "bangsue": "บางซื่อ",
    "chatuchak": "จตุจักร",
    "bangkholaem": "บางคอแหลม",
    "prawet": "ประเวศ",
    "khlongtoei": "คลองเตย",
    "suanluang": "สวนหลวง",
    "chomthong": "จอมทอง",
    "donmueang": "ดอนเมือง",
    "ratchathewi": "ราชเทวี",
    "latphrao": "ลาดพร้าว",
    "watthana": "วัฒนา",
    "bangkhae": "บางแค",
    "laksi": "หลักสี่",
    "saimai": "สายไหม",
    "khannayao": "คันนายาว",
    "saphansung": "สะพานสูง",
    "wangthonglang": "วังทองหลาง",
    "khlongsamwa": "คลองสามวา",
    "bangna": "บางนา",
    "thawiwatthana": "ทวีวัฒนา",
    "thungkhru": "ทุ่งครุ",
    "bangbon": "บางบอน",
}

# Other spellings seen in the index, in the Bangkok portal's section names, or common in romanised Thai.
_ALIASES: dict[str, str] = {
    "pranakorn": "phranakhon",
    "phranakorn": "phranakhon",
    "pranakhon": "phranakhon",
    "nongjok": "nongchok",
    "bangken": "bangkhen",
    "patumwan": "pathumwan",
    "pomprap": "pomprapsattruphai",
    "pomprab": "pomprapsattruphai",
    "pomprabsattruphai": "pomprapsattruphai",
    "prakanong": "phrakhanong",
    "phrakanong": "phrakhanong",
    "prakhanong": "phrakhanong",
    "meenburi": "minburi",
    "ladkrabang": "latkrabang",
    "lardkrabang": "latkrabang",
    "yanawa": "yannawa",
    "sampantawong": "samphanthawong",
    "sampanthawong": "samphanthawong",
    "samphantawong": "samphanthawong",
    "payathai": "phayathai",
    "phyathai": "phayathai",
    "huaykhwang": "huaikhwang",
    "huaykwang": "huaikhwang",
    "huaikwang": "huaikhwang",
    "khlongsarn": "khlongsan",
    "klongsan": "khlongsan",
    "klongsarn": "khlongsan",
    "talingchun": "talingchan",
    "bangkhuntien": "bangkhunthian",
    "bangkhunthien": "bangkhunthian",
    "bangkuntien": "bangkhunthian",
    "pasicharoen": "phasicharoen",
    "phasichareon": "phasicharoen",
    "nongkhame": "nongkhaem",
    "nongkham": "nongkhaem",
    "rajburana": "ratburana",
    "ratboorana": "ratburana",
    "bangplad": "bangphlat",
    "bangplat": "bangphlat",
    "dindang": "dindaeng",
    "bungkum": "buengkum",
    "bungkhum": "buengkum",
    "sathorn": "sathon",
    "bangsu": "bangsue",
    "jatujak": "chatuchak",
    "bangkolaem": "bangkholaem",
    "bangkorlaem": "bangkholaem",
    "pravet": "prawet",
    "klongtoey": "khlongtoei",
    "khlongtoey": "khlongtoei",
    "klongtoei": "khlongtoei",
    "jomthong": "chomthong",
    "donmuang": "donmueang",
    "rajthevi": "ratchathewi",
    "ratchatewi": "ratchathewi",
    "rajathewi": "ratchathewi",
    "ladprao": "latphrao",
    "ladphrao": "latphrao",
    "lardprao": "latphrao",
    "vadhana": "watthana",
    "wattana": "watthana",
    "bangkae": "bangkhae",
    "lakxi": "laksi",
    "kannayao": "khannayao",
    "saphan": "saphansung",  # the portal's section name
    "sapansung": "saphansung",
    "wangtonglang": "wangthonglang",
    "klongsamwa": "khlongsamwa",
    "taweewattana": "thawiwatthana",
    "thawiwattana": "thawiwatthana",
    "taweewatthana": "thawiwatthana",
    "thungkru": "thungkhru",
    "tungkru": "thungkhru",
}
_THAI: dict[str, str] = {name: slug for slug, name in DISTRICTS.items()}
_THAI_PREFIX = re.compile(r"^(สำนักงาน)?เขต")

PORTAL_HOST = "webportal.bangkok.go.th"  # one host, a section per district office: /bangna/..., /pranakorn/...
DISTRICT_BOOST = 2  # a district office's pages are queued ahead of the portal's shared file store
PATH_BOOST = 3  # extra for sections named in seeds.yaml `boost_paths`


def canonical_district(value: str | None) -> str | None:
    """The slug for a district named in Thai or in any romanisation we know; None for anything else."""
    if not value:
        return None
    text = value.strip()
    thai = _THAI_PREFIX.sub("", text).strip()
    if thai in _THAI:
        return _THAI[thai]
    key = re.sub(r"[^a-z]", "", text.lower())
    key = re.sub(r"^(khet|district)|(districtoffice|district)$", "", key)
    if key in DISTRICTS:
        return key
    return _ALIASES.get(key)


def _section(url: str) -> str:
    return urlsplit(url).path.strip("/").split("/", 1)[0].lower()


def district_of_url(url: str) -> str | None:
    """The district whose office section of the Bangkok portal this URL is in, if any."""
    if host_of(url) != PORTAL_HOST:
        return None
    return canonical_district(_section(url))


def queue_boost(url: str, overrides: dict[str, dict[str, Any]]) -> int:
    """How far ahead in its site's queue a URL goes: district office pages first, seeds.yaml boosts on top."""
    boost = DISTRICT_BOOST if district_of_url(url) else 0
    paths = overrides.get(host_of(url) or "", {}).get("boost_paths") or ()
    path = urlsplit(url).path.lower()
    if any(path == p.rstrip("/") or path.startswith(p) for p in paths):
        boost += PATH_BOOST
    return boost
