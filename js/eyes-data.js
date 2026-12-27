// Dec 23: Aoi's eyes follow the cursor. Per smug sprite: [x, y, w, h] box of the eye strip (eyes/<sprite>.webp: empty eye | iris | lashes+frame) on the 1280x1640 sprite, then iris width
const EYE_DATA = {"sprites/aoi-cozy-smug.webp":[614,241,110,46,20],"sprites/aoi-major-campus.webp":[545,268,111,44,19],"sprites/aoi-major-medical.webp":[574,277,115,42,20],"sprites/aoi-night-cardigan.webp":[611,234,108,47,20],"sprites/aoi-night-hoodie.webp":[574,253,118,48,24],"sprites/aoi-night-knit.webp":[604,237,112,42,20],"sprites/aoi-night-pastel.webp":[566,253,127,48,31],"sprites/aoi-night-robe.webp":[588,234,114,45,22],"sprites/aoi-night-satin-champagne.webp":[578,242,111,43,23],"sprites/aoi-night-satin.webp":[587,246,127,42,24],"sprites/aoi-night-sheep.webp":[598,235,113,45,22],"sprites/aoi-night-silk.webp":[604,234,109,45,21],"sprites/aoi-night-tee.webp":[567,258,121,42,25],"sprites/aoi-smug.webp":[634,249,116,49,25],"sprites/aoi-val-a1.webp":[509,248,126,46,26],"sprites/aoi-val-a2.webp":[582,246,130,46,33],"sprites/aoi-val-a3.webp":[574,250,128,48,31],"sprites/aoi-val-a4.webp":[554,243,127,49,30],"sprites/aoi-val-b2.webp":[526,245,126,46,31],"sprites/aoi-val-b3.webp":[534,243,130,49,33],"sprites/aoi-val-b4.webp":[599,241,115,43,22],"sprites/aoi-val-ur1.webp":[512,242,123,50,23],"sprites/aoi-weekend-smug.webp":[638,247,106,49,22],"sprites/aoi-winter-smug.webp":[631,250,108,50,22],"sprites/aoi-yukata-smug.webp":[620,247,116,49,22]};
// Dec 27: the new-style swimsuits all share one head, so they share one strip
EYE_DATA["sprites/aoi-swim-a1.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-swim-a2.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-swim-a3.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-swim-a4.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-swim-a5.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-swim-b1.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-swim-b2.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-swim-b3.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-swim-b4.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-swim-b5.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-swim-ur1.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-new-teacher.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-new-cozy.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-new-weekend.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-new-yukata.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-new-winter.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-new-medical.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-new-tech.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-new-science.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
EYE_DATA["sprites/aoi-new-campus.webp"] = [540, 288, 224, 90, 24, "aoi-swim-new.webp"];
