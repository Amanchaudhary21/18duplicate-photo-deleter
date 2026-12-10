# Duplicate Cleaner

iPhone र Android मा हुबहु उस्तै फोटो र भिडियो खोजेर थप कपी हटाउने एप।
JavaScript (React Native / Expo) मा लेखिएको छ। Android को Trash र SHA-256 भाग Java मा छ।

## के गर्छ
- सबै जाँच फोनभित्रै हुन्छ। सर्भर वा खाता छैन।
- पहिले रिजोल्युसन/अवधि मिलाउँछ, अनि फाइलको hash दाँज्छ (Android: SHA-256, iPhone: MD5)।
- हरेक समूहमा एउटा कपी रहन्छ (favourite, त्यसपछि सबैभन्दा पुरानो)।
- डिलिट गर्दा Trash (Android 11+) वा Recently Deleted (iPhone) मा जान्छ।
- क्लाउडमा मात्र रहेका iPhone फाइल डाउनलोड गर्दैन।

## अझै नभएको
- मिल्दोजुल्दो (similar) फोटो खोज्ने।
- एल्बममा भएको कपीलाई प्राथमिकता दिने।

## Chrome मा हेर्ने (preview)

```
npm install
npm run web
```

यो हेर्नका लागि मात्र हो: sample वा PC बाट छानेका फोटोमा डुप्लिकेट देखाउँछ, तर PC का फाइल डिलिट गर्दैन।

## फाइलहरू
- `App.js`, `src/` — एपको JavaScript
- `modules/media-trash/` — Android को Java कोड
- `__tests__/` — test

## चलाउने (PC)
Node.js 22+ चाहिन्छ। Android को लागि Android Studio र JDK 17 पनि।

```
npm install
npm test
npm run android     # USB ले जोडिएको फोन वा emulator
```

APK मात्र चाहिए GitHub को **Releases** पेजबाट `duplicate-cleaner.apk` download गर्नुहोस्।

iPhone मा build गर्न Mac र Xcode चाहिन्छ (`npm run ios`)।

## ध्यान दिनुहोस्
पहिलो पटक महत्त्वपूर्ण फोटोको backup राखेर थोरै फोटोमा डिलिट परीक्षण गर्नुहोस्।
