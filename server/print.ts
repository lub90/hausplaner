/** Texts from project files must not add lines or steer the terminal. */
export const oneLine = (text: string) => text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ')

export const print = (text: string) => console.log(oneLine(text))
export const printError = (text: string) => console.error(oneLine(text))
