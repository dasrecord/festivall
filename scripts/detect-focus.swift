import Foundation
import ImageIO
import Vision

// Reads image paths from stdin (one per line) and prints one JSON object per image
// with normalized, top-left-origin boxes: faces, attention saliency, and detected text.

func box(_ r: CGRect) -> [Double] {
    [Double(r.minX), Double(1 - r.maxY), Double(r.width), Double(r.height)]
}

while let path = readLine() {
    guard !path.isEmpty else { continue }
    var out: [String: Any] = ["path": path]
    let url = URL(fileURLWithPath: path) as CFURL
    let opts: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 1280,
    ]
    guard let src = CGImageSourceCreateWithURL(url, nil),
          let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary)
    else {
        out["error"] = "unreadable"
        print(String(data: try! JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
        continue
    }

    let faceReq = VNDetectFaceRectanglesRequest()
    let salReq = VNGenerateAttentionBasedSaliencyImageRequest()
    let textReq = VNRecognizeTextRequest()
    textReq.recognitionLevel = .accurate
    textReq.usesLanguageCorrection = false
    let handler = VNImageRequestHandler(cgImage: img, options: [:])
    try? handler.perform([faceReq, salReq, textReq])

    out["faces"] = (faceReq.results ?? []).map { box($0.boundingBox) }
    out["salient"] = (salReq.results?.first?.salientObjects ?? []).map { box($0.boundingBox) }
    out["text"] = (textReq.results ?? [])
        .filter { $0.confidence > 0.5 && $0.topCandidates(1).first.map { $0.string.count >= 3 } == true }
        .map { box($0.boundingBox) }
    print(String(data: try! JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
}
