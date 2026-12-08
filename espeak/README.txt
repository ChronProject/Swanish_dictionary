eSpeak NG, the speech synthesizer behind the Listen button (speech.js).

espeak-ng.js and espeak-ng.data are from @echogarden/espeak-ng-emscripten 0.3.5
(https://github.com/echogarden-project/espeak-ng-emscripten, built from
https://github.com/espeak-ng/espeak-ng). The data file is cut down to what the English voice needs:
phondata, phonindex, phontab, intonations, en_dict, lang/gmw/en and the voice variants in voices/!v.
espeak-ng.js is unchanged except for the file list in its loadPackage call, which matches the smaller
data file.

eSpeak NG is free software under the GNU General Public License, version 3 or later: see COPYING.
