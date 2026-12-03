export function logCall(path: string, status: number) {
  console.log(JSON.stringify({ simulated: true, method: "GET", path, status }));
}
