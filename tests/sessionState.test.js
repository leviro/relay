import {
  getConnectionState,
  replaceConnectionState,
  setConnectionState,
} from "../src/services/sessionState.js";

describe("WhatsApp session profile image safety", () => {
  afterEach(() => replaceConnectionState());

  test("only exposes cached raster data images to the browser", () => {
    setConnectionState({ profileImage: "/m1/v/t24/remote-thumbnail" });
    expect(getConnectionState().profileImage).toBeNull();

    setConnectionState({ profileImage: "https://pps.whatsapp.net/m1/image" });
    expect(getConnectionState().profileImage).toBeNull();

    const cachedImage = "data:image/jpeg;base64,YWJj";
    setConnectionState({ profileImage: cachedImage });
    expect(getConnectionState().profileImage).toBe(cachedImage);

    setConnectionState({
      profileImage: "data:image/svg+xml;base64,PHN2Zy8+",
    });
    expect(getConnectionState().profileImage).toBeNull();
  });
});
