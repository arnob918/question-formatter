/**
 * Lets the verification scripts import the app's own TypeScript modules.
 *
 * The app is bundled by Next, which resolves extensionless relative imports;
 * Node's ESM resolver does not. Rather than littering the source with `.ts`
 * extensions for the benefit of the scripts, this hook appends them. Node's
 * built-in type stripping does the rest, so the scripts exercise exactly the
 * code the app ships.
 */
export async function resolve(specifier, context, next) {
  if (specifier.startsWith(".") && !/\.[cm]?[jt]sx?$/i.test(specifier)) {
    try {
      return await next(`${specifier}.ts`, context);
    } catch {
      // Fall through to the default resolution below.
    }
  }
  return next(specifier, context);
}
