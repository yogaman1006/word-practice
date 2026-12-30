# 單字練習

手機用的練習頁，可以放到 iPhone 桌面全螢幕打開。

這裡只有空的頁面。單字、對話和答案都在使用者自己的 Firebase 裡，登入後才看得到。

- `firestore.rules`：貼到 Firestore 的規則，每個帳號只碰得到自己的資料。
- `box.json`：送新內容用的信箱，裡面都是上鎖的亂碼，只有本人登入後能打開。
- `tools/lock.mjs`：把新內容上鎖再放進信箱。原始檔不能放進這個資料夾。

字型 Gabarito：SIL Open Font License，見 `fonts/LICENSE.txt`。
