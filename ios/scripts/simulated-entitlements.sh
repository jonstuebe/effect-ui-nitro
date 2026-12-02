#!/bin/sh
# Writes the entitlements a simulator build embeds in the app binary.
#
# A simulator app gets its entitlements (application-identifier,
# keychain-access-groups, ...) from the binary's __TEXT,__entitlements and
# __TEXT,__ents_der sections, not from its code signature. Xcode fills those
# sections only when it signs the build, and `nitro-ui ios` builds with
# CODE_SIGNING_ALLOWED=NO, so without this the Keychain fails with
# errSecMissingEntitlement (-34018). The target's LD_ENTITLEMENTS_SECTION
# settings point the linker at the files written here, but only when Xcode
# isn't signing; when it is, Xcode writes its own.
set -eu

if [ "$PLATFORM_NAME" != "iphonesimulator" ] || [ "${CODE_SIGNING_ALLOWED:-YES}" = "YES" ]; then
  exit 0
fi

output="$DERIVED_FILE_DIR/Simulated.entitlements"
temporary="$output.tmp"
mkdir -p "$DERIVED_FILE_DIR"

# Start from the signed entitlements, with the variables Xcode would expand.
# There's no team without signing, so the identifier prefixes are empty.
if [ -n "${CODE_SIGN_ENTITLEMENTS:-}" ]; then
  sed \
    -e 's/\$(AppIdentifierPrefix)//g' \
    -e 's/\$(TeamIdentifierPrefix)//g' \
    -e 's/\$(PRODUCT_BUNDLE_IDENTIFIER)/'"$PRODUCT_BUNDLE_IDENTIFIER"'/g' \
    -e 's/\$(CFBundleIdentifier)/'"$PRODUCT_BUNDLE_IDENTIFIER"'/g' \
    "$SRCROOT/$CODE_SIGN_ENTITLEMENTS" > "$temporary"
else
  plutil -create xml1 "$temporary"
fi
plutil -replace application-identifier -string "$PRODUCT_BUNDLE_IDENTIFIER" "$temporary"
if ! plutil -extract keychain-access-groups raw "$temporary" > /dev/null 2>&1; then
  plutil -replace keychain-access-groups -json "[\"$PRODUCT_BUNDLE_IDENTIFIER\"]" "$temporary"
fi
plutil -convert xml1 "$temporary"

# Replace the files only when they change, so an unchanged build doesn't relink.
if ! cmp -s "$temporary" "$output"; then
  mv "$temporary" "$output"
  derq query -f xml --raw -i "$output" -o "$output.der"
else
  rm "$temporary"
fi
